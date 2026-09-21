#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — z.com Live Update (single script)
#
# Runs the WHOLE deploy pipeline with SSH password auth (no key needed):
#   [1/7] guard/commit local changes
#   [2/7] client regression tests (vitest — incl. modal-dropdown z-index)
#   [3/7] local commit hash
#   [4/7] git bundle (လက်ရှိ checkout ထားသော branch — master)
#   [5/7] upload bundle via SFTP
#   [6/7] run update.sh on the server
#   [7/7] verify deployed commit == local + health check
#
# Usage (Windows — double-click deploy/update-zcom.bat, or):
#   set RE_ROOT_PASSWORD=yourpassword
#   python deploy/update-zcom.py
#
#   --commit            commit uncommitted changes automatically (message
#                       'Deploy <MM-DD HH:MM>' via `git add -A`)
#   --no-verify         skip the final commit/health verification
#   --bundle PATH       bundle file name/path (default: app-update.bundle)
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


def main():
    args = sys.argv[1:]
    do_commit = "--commit" in args
    do_verify = "--no-verify" not in args
    bundle = None
    for i, a in enumerate(args):
        if a == "--bundle" and i + 1 < len(args):
            bundle = args[i + 1]
    bundle = bundle or "app-update.bundle"

    # Auto-install paramiko if missing
    try:
        import paramiko
    except ImportError:
        print("Installing paramiko...")
        subprocess.check_call([sys.executable, '-m', 'pip', 'install', 'paramiko'])
        import paramiko

    password = os.environ.get("RE_ROOT_PASSWORD") or getpass.getpass(f"{USER}@{HOST} password: ")

    print("=" * 60)
    print("  UMTK Real Estate - z.com Live Update")
    print(f"  {SITE_URL}  ({HOST})")
    print("=" * 60)

    # ---------- [1/6] guard / optional commit ----------
    print("\n[1/6] Checking uncommitted changes...")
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
    print("\n[5/7] Uploading bundle to server (SFTP)...")
    remote_bundle = f"/root/{os.path.basename(bundle)}"
    try:
        t = paramiko.Transport((HOST, 22))
        t.connect(username=USER, password=password)
        sftp = paramiko.SFTPClient.from_transport(t)
        try:
            sftp.put(bundle, remote_bundle)
            print(f"       ✓ uploaded {remote_bundle} ({sftp.stat(remote_bundle).st_size} bytes)")
        finally:
            sftp.close()
            t.close()
    except Exception as e:
        print(f"  [FAIL] upload failed: {e}")
        sys.exit(1)

    # ---------- [6/7] run update ----------
    print("\n[6/7] Running update.sh on server (10-15 min)...")
    try:
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(HOST, username=USER, password=password, timeout=20,
                       look_for_keys=False, allow_agent=False)
        stdin, stdout, stderr = client.exec_command(
            f"bash /root/update.sh {remote_bundle}", timeout=1200)
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        code = stdout.channel.recv_exit_status()
        if out:
            print(out[-3000:])  # last part of the update log
        if err:
            print("[stderr]", err[-2000:])
        client.close()
        if code != 0:
            print("  [FAIL] update.sh exited non-zero — see output above")
            sys.exit(1)
    except Exception as e:
        print(f"  [FAIL] ssh/update failed: {e}")
        sys.exit(1)

    # ---------- [7/7] verify ----------
    if not do_verify:
        print("\n✅ Update complete (verification skipped)")
        sys.exit(0)

    print("\n[6/6] Verifying deployed commit vs local...")
    server_commit = ""
    try:
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(HOST, username=USER, password=password, timeout=20,
                       look_for_keys=False, allow_agent=False)
        _, so, _ = client.exec_command(f"git -C {APP_DIR} rev-parse HEAD", timeout=30)
        server_commit = so.read().decode().strip()
        client.close()
    except Exception as e:
        print(f"  [WARN] could not read server commit: {e}")

    ok = server_commit == local_commit
    print(f"       local  = {local_commit}")
    print(f"       server = {server_commit}")
    if not ok:
        print("\n  ############################################################")
        print("  [WARN] Deployed commit does NOT match local!")
        print("  ############################################################")
        print("  The site is running the last deployed code, but the deploy")
        print("  above did not land as expected. Screenshot this output and")
        print("  send it to the developer.")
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
        print("       [WARN] health check still failing after retries — check pm2 logs re-app")

    print("\n" + "=" * 60)
    print("  ✅ Update complete — https://umtkrealestate.com")
    print(f"     Server code: {server_commit[:7]} = local {local_commit[:7]}")
    print("=" * 60)


if __name__ == "__main__":
    main()
