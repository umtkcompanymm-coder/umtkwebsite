#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — z.com One-Click Deploy (no local git history needed)
#
# ဒီ folder မှာ git repo မရှိရင်တောင် အလုပ်လုပ်သည် —
# (1) server (/opt/realestate) ၏ git history ကို bundle ဖြင့် ဦးစွာ ယူသည်
# (2) ထို history ကို temp folder တွင် clone လုပ်သည်
# (3) ဒီ folder (script ရှိရာနေရာ — ဘယ်နေရာမှာမဆို) မှ ဖိုင်များကို
#     work repo အပေါ်သို့ စီသည် (tracked ဖိုင်ပြောင်းလဲမှု + အသစ် အကုန်)
# (4) ပြောင်းလဲမှုကို commit → app-update.bundle (server repo ၏ branch — master) ဆောက်သည်
# (5) SFTP ဖြင့် server သို့ တင်သည် → /root/update.sh run
# (6) deployed commit == local + health check ဖြင့် verify
#
# လိုအပ်ချက်:  python 3 + git (Windows မှာ Git for Windows) — paramiko မရှိလျှင်
#               script က ကိုယ်တိုင် pip install လုပ်သည်
#
# Usage:
#   python deploy/deploy-zcom.py --server 118.27.151.191
#     password: RE_ROOT_PASSWORD env var သို့မဟုတ် prompt မှာ ရိုက်
#
# Test mode (SSH မလို — local မှာ pipeline စမ်းရန်):
#   python deploy/deploy-zcom.py --local-test C:/path/to/fake-server-repo
#     (fake-server-repo သည် .git ပါသော repo တစ်ခုဖြစ်ရမည် — upload/update/verify
#      အဆင့်တွေကို ကျော်၍ sync + commit + bundle သာ စမ်းပြသည်)
# ============================================================
import argparse
import getpass
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import ssl

HOST_DEFAULT = "118.27.151.191"
SSH_USER = "root"
APP_DIR = "/opt/realestate"
SITE_URL = "https://umtkrealestate.com"
REMOTE_BUNDLE = "/root/app-update.bundle"

# script ၏ ဖိုင်တည်ရှိရာ folder ၏ အပေါ် (project root) — ဘယ်နေရာမှာ ထားထားလဲ အလုပ်လုပ်ရန်
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_ROOT = os.path.dirname(SCRIPT_DIR)

# ⚠️ update.sh တစ်ခုတည်း မတင်ရ — update.sh ၏ 1/6 အဆင့်သည် restore point (pre-deploy backup)
# အတွက် deploy-snapshot.sh ကို **မဖြစ်မနေ** လိုသည် (မရှိလျှင် "❌ deploy-snapshot.sh မတွေ့ပါ —
# deploy ရပ်လိုက်သည်" ဖြင့် fail-closed ရပ်သည်)။ ထို အခြေအနေတွင် restore point တစ်ခုမှ
# မဖန်တီးသဖြင့် deploy/rollback-zcom.bat (One-Click Rollback) သည် "restore point မရှိသေး"
# ဖြင့် အမြဲ ကျရှုံးနေခဲ့သည်။ သုံးဖိုင် စလုံးကို deploy တိုင်း refresh တင်သည် (update-zcom.py နှင့် တူ)။
SERVER_SCRIPTS = ("update.sh", "rollback.sh", "deploy-snapshot.sh")

# Windows console က cp1252 ဖြင့် ✓ — စသည် Unicode မရိုက်နိုင် — UTF-8 ဖြင့် ရိုက်ရန်
# (bat wrapper က chcp 65001 ပြီးသားဖြစ်သော်လည်း python တိုက်ရိုက် run လျှင်လည်း မပျက်စေရ)
try:
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def run(cmd, cwd=None, check=True):
    """Local command (git/python) — Windows တွင် MSYS path conversion ပိတ်သည်."""
    env = dict(os.environ)
    if os.name == "nt":
        env["MSYS_NO_PATHCONV"] = "1"
    print("  $", " ".join(cmd) if isinstance(cmd, list) else cmd)
    r = subprocess.run(cmd, shell=isinstance(cmd, str), cwd=cwd, env=env,
                       capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        tail = (r.stderr or r.stdout or "")[-1500:]
        print("    [output]", tail)
        sys.exit(f"[FAIL] command exited {r.returncode}")
    return r


def git(args, cwd=None, check=True):
    return run(["git"] + args, cwd=cwd, check=check).stdout.strip()


def files_equal(a, b):
    """Content တူညီလား — line endings (CRLF vs LF) ကွာခြားချက်သာဆိုလျှင် တူညီဟု သတ်မှတ်သည်
    (git က add ချိန်တွင် normalize လုပ်မည့်အရာကို မလိုအပ်ဘဲ ပြန်မကူးရန်)"""
    try:
        with open(a, "rb") as fa, open(b, "rb") as fb:
            da, db = fa.read(), fb.read()
        if da == db:
            return True
        return da.replace(b"\r\n", b"\n") == db.replace(b"\r\n", b"\n")
    except OSError:
        return False


def is_ignored(workdir, rel):
    """git က ဒီ relative path ကို ignore လုပ်ထားလား? (node_modules/ dist/ .env .freebuff uploads…)"""
    return run(["git", "check-ignore", "-q", rel], cwd=workdir, check=False).returncode == 0


def sync_local_over(workdir, local_root):
    """Local project files များကို work repo အပေါ်သို့ စီသည်။

    - work repo (server history) ထဲက tracked ဖိုင်တိုင်းကို local နှင့် ယှဉ်၍
      မတူလျှင် local ဗားရှင်းဖြင့် အစားထိုးသည် (ဖျက်ခြင်း မလုပ် — လုံခြုံ)
    - local တွင် အသစ်ပါသော ဖိုင် (gitignore မဟုတ်) များကို ထည့်သည်
    - gitignore ဖြစ်သော အရာများ (node_modules/dist/.env/.freebuff/uploads/*.bundle…) ကို
      လုံးဝ မကူး (git add -A က ကာကွယ်ပြီးသားဖြစ်သော်လည်း bandwidth သက်သာရန်)
    """
    tracked = set(git(["ls-files"], cwd=workdir).splitlines())
    copied, added = [], []

    for root, dirs, files in os.walk(local_root):
        rel_root = os.path.relpath(root, local_root).replace(os.sep, "/")
        if rel_root == ".":
            rel_root = ""
        # ignored / .git folder များကို မဆင်းပါ
        kept = []
        for d in sorted(dirs):
            rel_d = f"{rel_root}/{d}" if rel_root else d
            if rel_d == ".git" or is_ignored(workdir, rel_d):
                continue
            kept.append(d)
        dirs[:] = kept
        for f in sorted(files):
            rel_f = f"{rel_root}/{f}" if rel_root else f
            if is_ignored(workdir, rel_f):
                continue
            src = os.path.join(root, f)
            dst = os.path.join(workdir, *rel_f.split("/"))
            if os.path.isfile(dst) and files_equal(src, dst):
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            (copied if rel_f in tracked else added).append(rel_f)

    print(f"       ✓ synced {len(copied)} modified + {len(added)} new file(s)")
    return copied, added


def ensure_paramiko():
    """Import paramiko; pip-install it first if missing (fresh machines)."""
    try:
        import paramiko
        return paramiko
    except ImportError:
        print("    \u26a0 paramiko not installed - installing with pip...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "paramiko"])
        import paramiko
        return paramiko


def ssh_connect(host, password=None):
    """SSH connect — **SSH key/agent ကို အရင်စမ်း**၊ မ ရမှ password ကို သုံးသည်။

    ဒီ server က root အတွက် password login ကို ပိတ်ထားသည်
    (sshd: PermitRootLogin prohibit-password)။ ထို့ကြောင့် password မှန်/မမှန်
    မ ဆိုင်ဘဲ password ဖြင့် ဝင်မရပါ — SSH key ဖြင့်သာ ဝင်ရသည်။
    key ကို အရင်စမ်းခြင်းဖြင့် password မ လိုဘဲ deploy အလုပ်လုပ်သည်။"""
    paramiko = ensure_paramiko()
    reasons = []

    # 1) SSH key / ssh-agent (~/.ssh/id_ed25519 ...)
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(host, username=SSH_USER, timeout=20,
                       look_for_keys=True, allow_agent=True)
        return client
    except paramiko.ssh_exception.NoValidConnectionsError:
        raise
    except paramiko.ssh_exception.SSHException as e:
        reasons.append(f"key/agent: {e}")
        client.close()

    # 2) password (ပေးထားလျှင်)
    if password:
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        try:
            client.connect(host, username=SSH_USER, password=password, timeout=20,
                           look_for_keys=False, allow_agent=False)
            return client
        except paramiko.ssh_exception.NoValidConnectionsError:
            raise
        except paramiko.ssh_exception.SSHException as e:
            reasons.append(f"password: {e}")
            client.close()

    raise paramiko.ssh_exception.AuthenticationException(
        " | ".join(reasons) or "no SSH key found and no password given")


def ssh_transport(host, password=None):
    """SFTP အတွက် authenticated Transport — SSHClient မှ ရယူသည်။

    ⚠️ bare `paramiko.Transport((host, 22))` ကို တိုက်ရိုက် သုံးလျှင် ဤ server တွင်
    channel ဖွင့်ခြင်း timeout ဖြစ်ပြီး SFTP ကျသည် (exec channel များသာ ရသည်) —
    ထို့ကြောင့် SSHClient (key/agent အရင်၊ မ ရမှ password) ဖြင့် ချိတ်ပြီး
    ၎င်း၏ transport ကို ပြန်ပေးသည်။"""
    client = ssh_connect(host, password)
    t = client.get_transport()
    if t is None:
        client.close()
        raise paramiko_ssh_exception("SSH transport is not available")
    # transport ပိတ်သည့်အခါ client ကိုပါ ပိတ်နိုင်ရန် ချိတ်ထားသည်
    t._umtk_client = client
    return t


def paramiko_ssh_exception(msg):
    paramiko = ensure_paramiko()
    return paramiko.ssh_exception.SSHException(msg)


def ssh_exec(client, cmd, timeout=1200):
    _, out, err = client.exec_command(cmd, timeout=timeout)
    out_s = out.read().decode("utf-8", "replace")
    err_s = err.read().decode("utf-8", "replace")
    code = out.channel.recv_exit_status()
    return code, out_s, err_s


def main():
    ap = argparse.ArgumentParser(description="UMTK z.com one-click deploy")
    ap.add_argument("--server", default=HOST_DEFAULT, help=f"SSH server (default {HOST_DEFAULT})")
    ap.add_argument("--local-test", metavar="DIR",
                    help="Test mode: use a local git repo as the server (no SSH)")
    ap.add_argument("--key-auth", action="store_true",
                    help="SSH key/agent ဖြင့် ဝင်မည် — password မ မေးပါ")
    args = ap.parse_args()

    host = args.server.strip() or HOST_DEFAULT
    password = os.environ.get("RE_ROOT_PASSWORD")

    print("=" * 60)
    print("  UMTK Real Estate — z.com One-Click Deploy")
    print(f"  local folder : {LOCAL_ROOT}")
    print(f"  server       : {SSH_USER}@{host}" + ("  (LOCAL TEST MODE)" if args.local_test else ""))
    print("=" * 60)

    # password မ ရှိလဲ ရသည် — SSH key ဖြင့် ဝင်မည် (Enter = key)
    if args.key_auth:
        password = None
    elif not args.local_test and not password:
        password = getpass.getpass(
            f"{SSH_USER}@{host} password (Enter = use the SSH key): ") or None

    tmp = tempfile.mkdtemp(prefix="umtk-deploy-")
    print(f"\n  temp work    : {tmp}")
    workdir = os.path.join(tmp, "work")
    history_bundle = os.path.join(tmp, "history.bundle")
    app_bundle = os.path.join(tmp, "app-update.bundle")

    success = False
    try:
        # ---------- [1/8] server history ----------
        print("\n[1/8] Fetching git history from server...")
        if args.local_test:
            server_repo = os.path.abspath(args.local_test)
            if not os.path.isdir(os.path.join(server_repo, ".git")):
                sys.exit(f"[FAIL] {server_repo} is not a git repo (local test)")
            git(["bundle", "create", history_bundle, "--all"], cwd=server_repo)
        else:
            paramiko = ensure_paramiko()
            try:
                client = ssh_connect(host, password)
            except paramiko.ssh_exception.AuthenticationException as e:
                sys.exit(
                    f"[FAIL] SSH login failed for {SSH_USER}@{host}\n"
                    f"       reason : {e}\n"
                    f"       • server က root password login ကို ပိတ်ထားလျှင် password မှန်လဲ ဝင်မရပါ\n"
                    f"       • SSH key ဖြင့် ဝင်ရန်: ssh root@{host}   (key ရှိပြီးသား ဖြစ်ရမည်)\n"
                    f"       • key မ ရှိလျှင်: ssh-keygen -t ed25519"
                )
            except paramiko.ssh_exception.NoValidConnectionsError as e:
                sys.exit(
                    f"[FAIL] port 22 is not reachable on {host}\n"
                    f"       · server firewall (fail2ban) က ဒီ IP ကို ပိတ်ထားနိုင်သည်\n"
                    f"       · ပြန်ဖွင့်ရန် (provider console မှ): fail2ban-client set sshd unbanip <your-ip>\n"
                    f"       · website (443) ပွင့်နေလျှင် server က အလုပ်လုပ်နေသည် — SSH သာ ပိတ်ခံရခြင်း"
                )
            except paramiko.SSHException as e:
                sys.exit(f"[FAIL] could not connect to {SSH_USER}@{host}: {e}")
            try:
                code, out, err = ssh_exec(client, f"git -C {APP_DIR} bundle create {REMOTE_BUNDLE} --all")
                if code != 0:
                    print("    [server out]", out[-1500:])
                    print("    [server err]", err[-1500:])
                    sys.exit("[FAIL] could not create history bundle on server")
                t = ssh_transport(host, password)
                sftp = paramiko.SFTPClient.from_transport(t)
                try:
                    sftp.get(REMOTE_BUNDLE, history_bundle)
                    print(f"       ✓ downloaded {REMOTE_BUNDLE} ({sftp.stat(REMOTE_BUNDLE).st_size} bytes)")
                finally:
                    sftp.close()
                    t.close()
            finally:
                client.close()
        print(f"       ✓ history bundle ready")

        # ---------- [2/8] clone ----------
        print("\n[2/8] Cloning history into temp work repo...")
        git(["clone", history_bundle, workdir])
        head = git(["rev-parse", "HEAD"], cwd=workdir)
        print(f"       ✓ cloned — server HEAD = {head[:12]}")

        # ---------- [3/8] overlay local files ----------
        print("\n[3/8] Overlaying local project files...")
        sync_local_over(workdir, LOCAL_ROOT)

        # ---------- [4/8] commit ----------
        print("\n[4/8] Committing changes...")
        # commit author မရှိလျှင် (Windows မှာ global git config မရှိတတ်) —
        # work repo အတွင်းသာ သတ်မှတ်သည် (global config ကို မထိ)
        if not git(["config", "user.email"], cwd=workdir, check=False):
            git(["config", "user.name", "UMTK Deploy"], cwd=workdir)
            git(["config", "user.email", "deploy@umtkrealestate.com"], cwd=workdir)
        git(["add", "-A"], cwd=workdir)
        status = git(["status", "--porcelain"], cwd=workdir)
        if not status:
            print("       ✓ no changes to deploy (local == server)")
        else:
            lines = status.splitlines()
            print(f"       {len(lines)} changed file(s):")
            for line in lines[:40]:
                print("       ", line)
            stamp = time.strftime("%m-%d %H:%M")
            changed = [l[3:].strip() for l in lines[:3]]
            msg = f"Deploy {stamp} — " + ", ".join(changed)
            git(["commit", "-m", msg], cwd=workdir)
        local_commit = git(["rev-parse", "HEAD"], cwd=workdir)
        print(f"       ✓ commit = {local_commit[:12]}")

        # ---------- [5/8] bundle ----------
        # branch ကို hard-code မလုပ်ပါ — clone လုပ်ထားသည့် server repo ရဲ့ branch (master) ကို
        # အတိုင်း bundle ဆောက်သည် → update.sh က refs/heads/master (သို့ main) ကို လက်ခံသည်
        work_branch = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd=workdir)
        print(f"\n[5/8] Building app-update.bundle ({work_branch})...")
        git(["bundle", "create", app_bundle, work_branch], cwd=workdir)
        size = os.path.getsize(app_bundle)
        print(f"       ✓ {os.path.basename(app_bundle)} ({size / 1024 / 1024:.1f} MB)")

        if args.local_test:
            # update.sh ၏ merge အဆင့်ကိုပါ simulate — bundle သည် server history ၏
            # နောက်တွင် ff-merge ရမည် (မရလျှင် production deploy မှာ ကျရှုံးမည်)
            print("\n[TEST] Simulating update.sh merge step (ff-only)...")
            git(["fetch", app_bundle, work_branch], cwd=server_repo)
            git(["merge", "--ff-only", "FETCH_HEAD"], cwd=server_repo)
            print("       ✓ ff-merge OK — bundle is deployable")
            print("\n" + "=" * 60)
            print("  ✅ LOCAL TEST PASSED — sync + commit + bundle + ff-merge OK")
            print("     (SSH upload / update.sh / verify ကို ကျော်ထားသည်)")
            print("=" * 60)
            success = True
            return

        # ---------- [6/8] upload ----------
        # 🔁 network ယာယီပြတ်မှု (WinError 10054/10060 …) — ၃ ကြိမ်အထိ backoff ဖြင့် ပြန်ကြိုးစားသည်
        def sftp_upload(host, password, local_path, remote_path, tries=3):
            import time as _t
            paramiko = ensure_paramiko()
            last = None
            for attempt in range(1, tries + 1):
                try:
                    t = ssh_transport(host, password)
                    sftp = paramiko.SFTPClient.from_transport(t)
                    try:
                        sftp.put(local_path, remote_path)
                        size = sftp.stat(remote_path).st_size
                        print(f"       ✓ uploaded {remote_path} ({size} bytes)" + (f"  (retry {attempt})" if attempt > 1 else ""))
                        return
                    finally:
                        sftp.close()
                        t.close()
                except Exception as e:
                    last = e
                    print(f"       ⚠️ upload failed ({e}) — retry {attempt}/{tries} in {attempt * 5}s…")
                    _t.sleep(attempt * 5)
            raise last

        print("\n[6/8] Uploading bundle to server (SFTP)...")
        sftp_upload(host, password, app_bundle, REMOTE_BUNDLE)

        # ---------- [7/8] run update.sh ----------
        # ⚠️ /root/*.sh သည် server ပေါ်က အဟောင်း ဖြစ်နိုင်သဖြင့် — local (deploy/) version
        # များကို အရင် upload ပြီးမှ run သည် — မဟုတ်ရင် local fix များ (ဥပမာ root npm install ·
        # restore point backup) ဘယ်တော့မှ မရောက် (silent stale)
        def sftp_put_text(local_path, remote_path, tries=3):
            """shell script များအတွက် — CRLF ဖြစ်နေလျှင် LF သို့ ပြောင်းပြီးမှ တင်
            (Linux bash က CRLF ကို မ နားလည် — "$'\r': command not found")"""
            with open(local_path, "rb") as f:
                data = f.read().replace(b"\r\n", b"\n")
            import time as _t
            paramiko = ensure_paramiko()
            last = None
            for attempt in range(1, tries + 1):
                try:
                    t = ssh_transport(host, password)
                    sftp = paramiko.SFTPClient.from_transport(t)
                    try:
                        with sftp.open(remote_path, "wb") as fo:
                            fo.write(data)
                        size = sftp.stat(remote_path).st_size
                        print(f"       ✓ /root/{os.path.basename(remote_path)} refreshed from local "
                              f"deploy/{os.path.basename(local_path)} ({size} bytes, LF)")
                        return
                    finally:
                        sftp.close()
                        t.close()
                except Exception as e:
                    last = e
                    print(f"       ⚠️ script upload failed ({e}) — retry {attempt}/{tries} in {attempt * 5}s…")
                    _t.sleep(attempt * 5)
            raise last

        print("\n[7/8] Uploading latest server scripts + running on server (5-15 min)...")
        # ⚠️ update.sh ကို ချည်း မတင်တော့ပါ — deploy-snapshot.sh (restore point) လည်း လိုသည်
        # (သို့) မဟုတ်လျှင် update.sh က 1/6 တွင် fail-closed ရပ်၍ restore point လုံးဝ မရ)။
        for _name in SERVER_SCRIPTS:
            _local = os.path.join(SCRIPT_DIR, _name)
            if not os.path.isfile(_local):
                print(f"       [WARN] deploy/{_name} မရှိ — ကျော် (deploy/update-zcom.bat ဖြင့် refresh နိုင်)")
                continue
            sftp_put_text(_local, f"/root/{_name}")
        client = ssh_connect(host, password)
        try:
            ssh_exec(client, "chmod 755 /root/update.sh /root/rollback.sh /root/deploy-snapshot.sh", timeout=15)
            code, out, err = ssh_exec(client, f"bash /root/update.sh {REMOTE_BUNDLE}", timeout=1500)
            if out:
                print(out[-4000:])
            if err:
                print("[stderr]", err[-2000:])
            if code != 0:
                # ⚠️ ဤ အမှား ဖြစ်ပြီဆိုလျှင် update.sh က **ဘယ်အဆင့်တွင် ရပ်သည်ကို** အထက်က log ကနေ မြင်ရသည်။
                # 1/6 (restore point) တွင် ရပ်သည့် အ​ဖြစ်များသည် — restore point မ ရှိလျှင် rollback လုံးဝ လုပ်မရ။
                print("\n  [FAIL] update.sh exited non-zero — အထက်က log ကို ကြည့်ပါ")
                print("         • '1/6 restore point' တွင် ရပ်လျှင် → deploy-snapshot.sh မ ရှိခြင်း (သို့) pg_dump / disk နေရာ ပြဿနာ")
                print("         • ထို အခြေအနေတွင် restore point မ ဖန်တီးသသဖြင့် deploy/rollback-zcom.bat သည်")
                print("           \"restore point မရှိသေး\" ဖြင့် ကျရှုံးမည် — အကြောင်းရင်း ကို ၎င်း ကိုယ်တိုင် ပြသည်")
                print("         • ပြန်စမ်းရန် — deploy/update-zcom.bat (scripts refresh ပါ) တစ်ကြိမ် run ပါ")
                sys.exit(1)
        finally:
            client.close()

        # ---------- [8/8] verify ----------
        print("\n[8/8] Verifying deployed commit + health...")
        client = ssh_connect(host, password)
        try:
            _, out, _ = ssh_exec(client, f"git -C {APP_DIR} rev-parse HEAD", timeout=30)
            server_commit = out.strip()
        finally:
            client.close()

        # 🗄 Migration စစ်ဆေးချက် — update.sh ၏ [6/7] က `npm run migrate` ကို restart မတိုင်မီ run ပြီးသား
        #    ဖြစ်ရမည်။ pending ကျန်နေလျှင် ကုဒ်အသစ်က column အသစ်ကို မ တွေ့ဘဲ 500 ဖြစ်နိုင်သဖြင့်
        #    deploy ကို ကျရှုံးစေသည် (fail-closed — "site up but broken" ထက် ပိုကောင်း)။
        client = ssh_connect(host, password)
        try:
            _, mout, merr = ssh_exec(client, f"cd {APP_DIR}/server && npm run migrate:status", timeout=180)
            status_text = (mout or "") + (merr or "")
            for line in [l for l in status_text.strip().splitlines() if l.strip()][-3:]:
                print(f"       {line.strip()}")
        finally:
            client.close()
        if "0 pending" not in status_text:
            sys.exit("[FAIL] migration pending ကျန်နေသည် — DB အသစ်မရသေးဘဲ ကုဒ်အသစ် run နေနိုင်သည် "
                     "(server: cd /opt/realestate/server && npm run migrate)")
        ok = server_commit == local_commit
        print(f"       local  = {local_commit}")
        print(f"       server = {server_commit or '(none)'}")
        if not ok:
            sys.exit("[WARN] deployed commit does not match local — site may still be on old code")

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
            print("       [WARN] health check still failing — check journalctl -u re-app@3001 -n 80 --no-pager")

        print("\n" + "=" * 60)
        print("  ✅ Update complete — https://umtkrealestate.com")
        print(f"     Server code: {server_commit[:7]} = local {local_commit[:7]}")
        print("=" * 60)
        success = True

    finally:
        if success:
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            print(f"\n  temp work kept for debugging: {tmp}")


if __name__ == "__main__":
    main()
