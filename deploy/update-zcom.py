#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — z.com Live Update (single script)
#
# Runs the WHOLE deploy pipeline with SSH password auth (no key needed):
#   [1/7] guard/commit local changes
#   [2/7] client regression tests (vitest — incl. modal-dropdown z-index)
#   [3/7] local commit hash
#   [4/7] git bundle (လက်ရှိ checkout ထားသော branch — master)
#   [5/7] upload bundle + server scripts (update/rollback/snapshot) via SFTP
#   [6/7] run update.sh on the server (restore point ကို အလိုအလျောက် ယူသည်)
#   [7/7] verify deployed commit == local + health check
#        └─ ကျရှုံးလျှင် **ခလုတ်တစ်ချက် rollback** (code သာ / code + database) ကို မေးသည်
#
# Usage (Windows — double-click deploy/update-zcom.bat, or):
#   set RE_ROOT_PASSWORD=yourpassword
#   python deploy/update-zcom.py
#
#   --commit            commit uncommitted changes automatically (message
#                       'Deploy <MM-DD HH:MM>' via `git add -A`)
#   --no-verify         skip the final commit/health verification
#   --bundle PATH       bundle file name/path (default: app-update.bundle)
#   --auto-rollback=M   deploy ကျရှုံးလျှင် မေးခြင်းမရှိ rollback (M = code | code+db)
#
# Password resolution order: RE_ROOT_PASSWORD env var → getpass prompt.
# ============================================================
import getpass
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import ssl

HOST = "118.27.151.191"
USER = "root"
APP_DIR = "/opt/realestate"
SITE_URL = "https://umtkrealestate.com"

RUNNING_ON_WINDOWS = os.name == "nt"

# Windows console က cp1252 ဖြင့် စာလုံးများ (✓ ၁၈၈၆…) မရိုက်နိုင် — UTF-8 ဖြင့် ရိုက်ရန်
# (bat wrapper က chcp 65001 ပြီးသားဖြစ်သော်လည်း python တိုက်ရိုက် run လျှင်လည်း မပျက်စေရ)
try:
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def run(cmd, cwd=None, check=True):
    """Run a local command. On Windows Git Bash, disable MSYS path conversion
    so arguments like /opt/realestate reach ssh as-is (not C:/Program Files/Git/...)."""
    env = dict(os.environ)
    if RUNNING_ON_WINDOWS:
        env["MSYS_NO_PATHCONV"] = "1"
    print("  $", " ".join(cmd) if isinstance(cmd, list) else cmd)
    # encoding="utf-8", errors="replace" — npm test (vitest) က ANSI အရောင်ကုဒ် + မြန်မာစာ
    # (UTF-8) ထုတ်သည် · Windows ၏ မူလ cp1252 ဖြင့် decode လုပ်ပါက background reader thread ထဲ
    # UnicodeDecodeError တက်ပြီး ကြောက်စရာ traceback ပေါ်သည် (test ရလဒ်ကို မထိခိုက်သော်လည်း)
    return subprocess.run(cmd, shell=isinstance(cmd, str), cwd=cwd, env=env,
                          capture_output=True, text=True,
                          encoding="utf-8", errors="replace", check=check)


def git(args, cwd=None, check=True):
    r = run(["git"] + args, cwd=cwd, check=check)
    return r.stdout.strip()


# ---------------- SSH/SFTP helpers (bundle · server scripts · rollback) ----------------
def ensure_paramiko():
    """Import paramiko; pip-install it first if missing (fresh machines)."""
    try:
        import paramiko
        return paramiko
    except ImportError:
        print("Installing paramiko...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "paramiko"])
        import paramiko
        return paramiko


def _transport(host, password=None):
    """key/agent အရင်၊ မ ရမှ password — server က root password login ကို ပိတ်ထားနိုင်သည်။

    ⚠️ bare `paramiko.Transport((host, 22))` ကို တိုက်ရိုက် သုံးလျှင် channel ဖွင့်ခြင်း
    timeout ဖြစ်ပြီး SFTP ကျတတ်သည် — ထို့ကြောင့် SSHClient မှ transport ကို ရယူသည်။"""
    paramiko = ensure_paramiko()
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(host, username=USER, timeout=20, look_for_keys=True, allow_agent=True)
    except paramiko.ssh_exception.SSHException:
        client.close()
        if not password:
            raise
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(host, username=USER, password=password, timeout=20,
                       look_for_keys=False, allow_agent=False)
    t = client.get_transport()
    t._umtk_client = client  # transport ပိတ်လျှင် client ကိုပါ ပိတ်နိုင်ရန်
    return t


def sftp_put(host, password, local_path, remote_path):
    paramiko = ensure_paramiko()
    t = _transport(host, password)
    try:
        sftp = paramiko.SFTPClient.from_transport(t)
        try:
            sftp.put(local_path, remote_path)
            return sftp.stat(remote_path).st_size
        finally:
            sftp.close()
    finally:
        t.close()


def _lf_bytes(path):
    """ဖိုင်ကို ဖတ်ပြီး CRLF → LF ပြောင်းထားသော bytes ပြန် (temp ဖိုင် မ လိုသည်)"""
    with open(path, "rb") as f:
        return f.read().replace(b"\r\n", b"\n")


def sftp_put_text(host, password, local_path, remote_path):
    """shell script များအတွက် — CRLF ဖြစ်နေလျှင် LF သို့ ပြောင်းပြီးမှ တင်
    (Linux bash က CRLF ကို မ နားလည် — "$'\r': command not found")"""
    data = _lf_bytes(local_path)
    paramiko = ensure_paramiko()
    t = _transport(host, password)
    try:
        sftp = paramiko.SFTPClient.from_transport(t)
        try:
            with sftp.open(remote_path, "wb") as fo:
                fo.write(data)
            return sftp.stat(remote_path).st_size
        finally:
            sftp.close()
    finally:
        t.close()


def ssh_run(host, password, cmd, timeout=1200):
    """Remote command → (exit_code, stdout, stderr)"""
    paramiko = ensure_paramiko()
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(host, username=USER, password=password, timeout=20,
                   look_for_keys=True, allow_agent=True)
    try:
        _, out, err = client.exec_command(cmd, timeout=timeout)
        o = out.read().decode("utf-8", "replace")
        e = err.read().decode("utf-8", "replace")
        return out.channel.recv_exit_status(), o, e
    finally:
        client.close()


# ⚠️ ဤ script များကို deploy တိုင်း /root/ သို့ refresh လုပ်သည် — server ပေါ်က ဖိုင်
# အဟောင်း ဖြစ်နေလျှင် pre-deploy backup / rollback feature လုပ်ဆောင်မည် မဟုတ်ပါ
SERVER_SCRIPTS = ["update.sh", "rollback.sh", "deploy-snapshot.sh"]


def upload_server_scripts(host, password):
    """local deploy/*.sh ကို /root/ သို့ တင် — **LF သေတက် ညှိပြီးမှ**

    ⚠️ Windows checkout (core.autocrlf=true) တွင် CRLF ဖြစ်နိုင်သည် — ထို အတိုင်း
    SFTP ဖြင့် တင်လျှင် Linux ပေါ် bash က "$'\r': command not found" ဖြင့် ကျမည်။
    ထို့ကြောင့် temp သို့ LF-only အဖြစ် ကူးပြီးမှ တင်သည် (`.gitattributes` က
    ကာကွယ်ပေမဲ့ — ဖိုင် local မှာ ပြင်ထားလျှင်/ဖိုင် ဖြစ်နေလျှင် double safety)။
    """
    here = os.path.dirname(os.path.abspath(__file__))
    tmp = tempfile.mkdtemp(prefix="umtk-scripts-")
    try:
        for name in SERVER_SCRIPTS:
            local = os.path.join(here, name)
            if not os.path.isfile(local):
                print(f"       [WARN] deploy/{name} မရှိ — ကျော်")
                continue
            size = sftp_put_text(host, password, local, f"/root/{name}")
            print(f"       ✓ /root/{name} ({size} bytes, LF)")
        ssh_run(host, password, "chmod 755 /root/update.sh /root/rollback.sh /root/deploy-snapshot.sh", timeout=30)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def offer_rollback(host, password, reason, mode, default_choice="1"):
    """Deploy ကျရှုံးလျှင် — deploy မတိုင်မီ ယူထားသော restore point သို့ ခလုတ်တစ်ချက် ပြန်တင်

    mode=None → လူကို မေးသည် (tty); mode='code'|'code+db' → မေးခြင်းမရှိ တိုက်ရိုက် run
    """
    print("\n" + "=" * 60)
    print("  [FAIL]", reason)
    print("=" * 60)
    print("  server ကို deploy မတိုင်မီ ယူထားသော restore point သို့ ခလုတ်တစ်ချက် ပြန်တင်နိုင်သည်")
    print("  (restore point စာရင်း — deploy/rollback-zcom.bat · သို့  bash /root/rollback.sh --list)")
    if mode is None:
        if not sys.stdin.isatty():
            print("  → non-interactive run — auto-rollback မ လုပ်ပါ (--auto-rollback=code | code+db ဖြင့် run နိုင်)")
            return False
        try:
            ans = input(f"  ပြန်တင်မလား?  [1] code သာ   [2] code + database   [3] မလုပ်ပါ  → [{default_choice}]: ").strip() or default_choice
        except (EOFError, KeyboardInterrupt):
            ans = "3"
        mode = {"1": "code", "2": "code+db"}.get(ans)
        if mode is None:
            print("  → မလုပ်ပါ။ နောက်မှ လုပ်နိုင်သည် — deploy/rollback-zcom.bat (Windows)")
            return False
    with_db = " --with-db" if mode == "code+db" else ""
    print(f"\n  🛟 One-click rollback ({'code + database' if with_db else 'code သာ'}) — ခဏ စောင့်ပါ (2-6 min)...")
    try:
        rc, out, err = ssh_run(host, password, f"bash /root/rollback.sh{with_db} --yes", timeout=1800)
    except Exception as e:
        print(f"  [FAIL] rollback ဆက်သွယ်မှု ကျရှုံး: {e}")
        return False
    if out:
        print(out[-3500:])
    if err:
        print("[stderr]", err[-2000:])
    if rc != 0:
        print("  [FAIL] rollback လည်း ကျရှုံး — server ပေါ် ကိုယ်တိုင် စစ်ပါ:  bash /root/rollback.sh --list")
        return False
    print("  ✓ rollback ပြီးမြောက် (site ပြန် online စစ်ရန် — browser ဖြင့် စမ်းပါ)")
    return True


def main():
    args = sys.argv[1:]
    do_commit = "--commit" in args
    do_verify = "--no-verify" not in args
    bundle = None
    auto_rollback = None   # None = မေးသည် · 'code' | 'code+db' = မေးခြင်းမရှိ run
    for i, a in enumerate(args):
        if a == "--bundle" and i + 1 < len(args):
            bundle = args[i + 1]
        if a == "--auto-rollback" and i + 1 < len(args):
            auto_rollback = {"code": "code", "code+db": "code+db", "db": "code+db"}.get(args[i + 1].strip().lower())
        elif a.startswith("--auto-rollback="):
            auto_rollback = {"code": "code", "code+db": "code+db", "db": "code+db"}.get(a.split("=", 1)[1].strip().lower())
        elif a == "--rollback-help":
            print("rollback: deploy/rollback-zcom.bat  (သို့)  bash /root/rollback.sh --list")
            sys.exit(0)
    bundle = bundle or "app-update.bundle"

    # SSH target — SSH/SFTP helper များသည် `host` ကို parameter အဖြစ် လက်ခံသည်။
    # ⚠️ ဤစာလုံး ဖျောက်လျှင် [5/7] upload တွင် NameError (name 'host' is not defined)
    #    ဖြစ်ပြီး bundle မ တင်ဘဲ deploy ရပ်သွားသည် (2026-10-07 တွင် ဖြစ်ခဲ့သည်)။
    host = HOST

    # Auto-install paramiko if missing
    try:
        import paramiko
    except ImportError:
        print("Installing paramiko...")
        subprocess.check_call([sys.executable, '-m', 'pip', 'install', 'paramiko'])
        import paramiko

    password = os.environ.get("RE_ROOT_PASSWORD") or None
    if "--key-auth" in sys.argv:
        password = None
    elif not password:
        password = getpass.getpass(
            f"{USER}@{host} password (Enter = use the SSH key): ") or None

    print("=" * 60)
    print("  UMTK Real Estate - z.com Live Update")
    print(f"  {SITE_URL}  ({host})")
    print("=" * 60)

    # ---------- [1/6] guard / optional commit ----------
    print("\n[1/7] Checking uncommitted changes...")
    status = git(["status", "--porcelain"])
    if status:
        if do_commit:
            stamp = time.strftime("%m-%d %H:%M")
            git(["add", "-A"])
            git(["commit", "-m", f"Deploy {stamp}"])
            print(f"       ✓ committed {len(status.splitlines())} file(s)")
        else:
            print("\n  ############################################################")
            print("  [STOP] Uncommitted changes exist! Server only gets committed code.")
            print("  ############################################################")
            print(status)
            print("\n  Either commit them first, or re-run with --commit to auto-commit:")
            print("     python deploy/update-zcom.py --commit")
            sys.exit(1)
    else:
        print("       ✓ working tree clean")

    # ---------- [2/7] client regression tests ----------
    # Runs against the exact committed state — a failing regression (e.g.
    # SearchableSelect menu hidden behind the modal backdrop) aborts the deploy
    # before the bundle is ever built or uploaded.
    print("\n[2/7] Running client regression tests (vitest)...")
    try:
        run("npm test", cwd="client")
        print("       ✓ client tests passed")
    except subprocess.CalledProcessError:
        print("  ############################################################")
        print("  [STOP] Client tests failed! Fix them before deploying.")
        print("  ############################################################")
        sys.exit(1)

    # ---------- [3/7] local commit ----------
    print("\n[3/7] Local commit hash...")
    local_commit = git(["rev-parse", "HEAD"])
    print(f"       local  = {local_commit}")

    # ---------- [4/7] bundle ----------
    # branch ကို hard-code မလုပ်ပါ — လက်ရှိ checkout ထားသည့် branch (master) ကို bundle ဆောက်သည်။
    # (hard-code လုပ်ထားလျှင် တခြား branch ပေါ်မှ deploy လုပ်မိလျှင် အလွန်ဟောင်းသော
    #  commit များ တိတ်တဆိတ် ရောက်သွားနိုင်သည် — server က HEAD == bundle commit ကိုသာ စစ်သည်)
    branch = git(["rev-parse", "--abbrev-ref", "HEAD"])
    print(f"\n[4/7] Building git bundle ({branch})...")
    git(["bundle", "create", bundle, branch])
    size = os.path.getsize(bundle)
    print(f"       {bundle} ({size / 1024 / 1024:.1f} MB)")

    # ---------- [5/7] upload ----------
    print("\n[5/7] Uploading bundle + server scripts (SFTP)...")
    remote_bundle = f"/root/{os.path.basename(bundle)}"
    try:
        print(f"       ✓ uploaded {remote_bundle} ({sftp_put(host, password, bundle, remote_bundle)} bytes)")
        # server ပေါ်က update.sh/rollback.sh/deploy-snapshot.sh ကို local (repo) version ဖြင့် refresh
        # — မဟုတ်လျှင် pre-deploy backup + rollback feature သည် server ပေါ် မရောက်ပါ
        upload_server_scripts(host, password)
    except Exception as e:
        print(f"  [FAIL] upload failed: {e}")
        sys.exit(1)

    # ---------- [6/7] run update ----------
    print("\n[6/7] Running update.sh on server (10-15 min)...")
    try:
        code, out, err = ssh_run(host, password, f"bash /root/update.sh {remote_bundle}", timeout=1800)
        if out:
            print(out[-3000:])  # last part of the update log
        if err:
            print("[stderr]", err[-2000:])
    except Exception as e:
        print(f"  [FAIL] ssh/update failed: {e}")
        offer_rollback(host, password, "ssh/update ဆက်သွယ်မှု ကျရှုံး — deploy မ ပြီးမြောက်", auto_rollback)
        sys.exit(1)
    if code != 0:
        offer_rollback(host, password, "update.sh exited non-zero — see output above", auto_rollback)
        sys.exit(1)

    # ---------- [7/7] verify ----------
    if not do_verify:
        print("\n✅ Update complete (verification skipped)")
        sys.exit(0)

    print("\n[7/7] Verifying deployed commit vs local...")
    server_commit = ""
    try:
        rc, out, _ = ssh_run(host, password, f"git -C {APP_DIR} rev-parse HEAD", timeout=60)
        if rc == 0 and out.strip():
            server_commit = out.strip().splitlines()[-1].strip()
    except Exception as e:
        print(f"  [WARN] could not read server commit: {e}")

    ok = server_commit == local_commit
    print(f"       local  = {local_commit}")
    print(f"       server = {server_commit}")
    if not ok:
        offer_rollback(host, password,
                       "Deployed commit does NOT match local — deploy မ ရောက်ပါ",
                       auto_rollback)
        sys.exit(1)

    # health check — restart ပြီးချိန် app က စတင်နေဆဲဖြစ်၍ 502 ဖြစ်တတ်သည် — ၁၅ စက္ကန့် အထိ ပြန်ကြိုးစား
    ctx = ssl.create_default_context()
    healthy = False
    for attempt in range(6):
        try:
            with urllib.request.urlopen(f"{SITE_URL}/api/health", timeout=15, context=ctx) as r:
                body = r.read().decode("utf-8", "replace")
                print(f"       ✓ {SITE_URL}/api/health -> HTTP {r.status} {body[:80]}")
                healthy = True
                break
        except Exception as e:
            print(f"       … health not ready yet (attempt {attempt + 1}/6): {e}")
            time.sleep(5)
    if not healthy:
        print("       [WARN] health check still failing after retries — check journalctl -u re-app@3001 -n 80 --no-pager")
        if offer_rollback(host, password,
                          "health check ကျရှုံး — site မ တက်ပါ (server စတင်နေဆဲ ဖြစ်နိုင်)",
                          auto_rollback, default_choice="3"):
            print("\n  🛟 ခလုတ်တစ်ချက် rollback ပြီး — ရလဒ်ကို ကိုယ်တိုင် စစ်ဆေးပါ")
            sys.exit(1)

    print("\n" + "=" * 60)
    print("  ✅ Update complete — https://umtkrealestate.com")
    print(f"     Server code: {server_commit[:7]} = local {local_commit[:7]}")
    print("=" * 60)


if __name__ == "__main__":
    main()
