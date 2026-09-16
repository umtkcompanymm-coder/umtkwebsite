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


def ssh_connect(host, password):
    paramiko = ensure_paramiko()
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(host, username=SSH_USER, password=password, timeout=20,
                   look_for_keys=False, allow_agent=False)
    return client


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
    args = ap.parse_args()

    host = args.server.strip() or HOST_DEFAULT
    password = os.environ.get("RE_ROOT_PASSWORD")

    print("=" * 60)
    print("  UMTK Real Estate — z.com One-Click Deploy")
    print(f"  local folder : {LOCAL_ROOT}")
    print(f"  server       : {SSH_USER}@{host}" + ("  (LOCAL TEST MODE)" if args.local_test else ""))
    print("=" * 60)

    if not args.local_test and not password:
        password = getpass.getpass(f"{SSH_USER}@{host} password: ")
    if not args.local_test and not password:
        sys.exit("[FAIL] no password given")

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
            except paramiko.ssh_exception.AuthenticationException:
                sys.exit(f"[FAIL] SSH authentication failed for {SSH_USER}@{host} - check the root password")
            except paramiko.SSHException as e:
                sys.exit(f"[FAIL] could not connect to {SSH_USER}@{host}: {e}")
            try:
                code, out, err = ssh_exec(client, f"git -C {APP_DIR} bundle create {REMOTE_BUNDLE} --all")
                if code != 0:
                    print("    [server out]", out[-1500:])
                    print("    [server err]", err[-1500:])
                    sys.exit("[FAIL] could not create history bundle on server")
                t = paramiko.Transport((host, 22))
                t.connect(username=SSH_USER, password=password)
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
                    t = paramiko.Transport((host, 22))
                    t.connect(username=SSH_USER, password=password)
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
        # ⚠️ /root/update.sh သည် server ပေါ်က အဟောင်း ဖြစ်နိုင်သဖြင့် — bundle ထဲက local
        # deploy/update.sh (နောက်ဆုံး version) ကို အရင် upload ပြီးမှ run သည် —
        # မဟုတ်ရင် local fix များ (ဥပမာ root npm install) ဘယ်တော့မှ မရောက် (silent stale)
        print("\n[7/8] Uploading latest update.sh + running on server (5-15 min)...")
        sftp_upload(host, password, os.path.join(SCRIPT_DIR, "update.sh"), "/root/update.sh")
        client = ssh_connect(host, password)
        try:
            ssh_exec(client, "chmod 755 /root/update.sh", timeout=15)
            print("       ✓ /root/update.sh refreshed from local deploy/update.sh")
            code, out, err = ssh_exec(client, f"bash /root/update.sh {REMOTE_BUNDLE}", timeout=1500)
            if out:
                print(out[-4000:])
            if err:
                print("[stderr]", err[-2000:])
            if code != 0:
                sys.exit("[FAIL] update.sh exited non-zero — see output above")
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
            print("       [WARN] health check still failing — check pm2 logs re-app")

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
