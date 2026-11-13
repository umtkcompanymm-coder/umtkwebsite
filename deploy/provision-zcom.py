#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — z.com **Provision** (server လုံးဝ မရှိသေးသည့် အခြေအနေ)
#
# ဒီ script က "ဗလာ VPS" ကို app run နိုင်သည့် server ဖြစ်လာစေရန် အားလုံး လုပ်ပေးသည်။
# အသုံးပြုသူ ရိုက်ထည့်ရမည်မှာ **SSH root password တစ်ခုတည်း** သာ —
#   · PostgreSQL password  → အလိုအလျောက် random (တစ်ကြိမ်သာ ပြသည်)
#   · JWT_SECRET           → အလိုအလျောက် (မရှိလျှင် server မ တက်)
#   · SETTINGS_ENCRYPTION_KEY → အလိုအလျောက် (setup.sh)
#   · domain / SSL         → server ပေါ် ရှိပြီးသား config ကို ပြန်သုံး · မရှိလျှင်
#                            umtkrealestate.com + SSL best-effort (DNS မညွှန်သေးလျှင် ကျော်)
#
# လုပ်ဆောင်ချက် အစဉ်:
#   [1/8] SSH ချိတ် + server အခြေအနေ စစ် (OS · disk · app ရှိပြီးသားလား)
#   [2/8] အခြေခံ package (git/rsync/curl/openssl) — bundle clone + setup.sh အတွက်
#   [3/8] local ကုဒ်မှ full bundle ဆောက် (local git history မလိုပါ)
#   [4/8] bundle + server scripts ကို SFTP ဖြင့် တင်
#   [5/8] setup.sh run (PostgreSQL · Node · .env · build · PM2 · nginx · SSL)
#   [6/8] app တကယ် တက်မတက် စစ် (pm2 status · /api/health · nginx -t)
#   [7/8] ရလဒ် + password တစ်ကြိမ် ပြ
#   [8/8] နောက်တစ်ကြိမ် update လုပ်ရန် လမ်းညွှန်
#
# လိုအပ်ချက်: python 3 + git (Windows မှာ Git for Windows) — paramiko မရှိလျှင်
#             script ကိုယ်တိုင် pip install လုပ်သည်
#
# Usage:
#   python deploy/provision-zcom.py --server 118.27.151.191
#     password: RE_ROOT_PASSWORD env var သို့မဟုတ် prompt
#
#   --domain DOMAIN    domain ကို အတင်းသတ်မှတ် (မပေးလျှင် server ပေါ် SITE_URL → default)
#   --no-ssl           SSL ကို လုံးဝ မ ကြိုးစားပါ
#   --force            app ရှိပြီးသားဖြစ်လျှင်လည်း ဆက် (repair) — .env ကို မဖျက်ပါ
# ============================================================
import argparse
import getpass
import os
import secrets
import shutil
import socket
import string
import subprocess
import sys
import tempfile
import time

HOST_DEFAULT = "118.27.151.191"
SSH_USER = "root"
APP_DIR = "/opt/realestate"
REMOTE_BUNDLE = "/root/app-full.bundle"
DEFAULT_DOMAIN = "umtkrealestate.com"
MIN_FREE_MB = 3000

# server ပေါ်သို့ တင်ရမည့် script များ (setup.sh က install-chrome-deps.sh ကို လိုသည် ·
# update/rollback/snapshot တို့ကို နောက် deploy များ အသုံးပြုသည်)
SERVER_SCRIPTS = ("setup.sh", "install-chrome-deps.sh", "update.sh", "rollback.sh", "deploy-snapshot.sh")

# local bundle ဆောက်ရာတွင် မကူးရမည့် folder များ (bandwidth + build artifact မလို)
SKIP_DIRS = {
    ".git", "node_modules", "dist", "build", "uploads", "coverage", ".vite", ".cache",
    "test-results", "playwright-report", "backups", "__pycache__", ".freebuff",
    ".idea", ".vscode", "venv", ".venv", "tmp",
}
SKIP_FILES = {".env", ".env.local", ".env.production", "app-update.bundle", "app-full.bundle"}
SKIP_SUFFIX = (".bundle", ".log", ".pyc")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_ROOT = os.path.dirname(SCRIPT_DIR)

# Windows console က Unicode (✓ · မြန်မာ) မရိုက်နိုင် — UTF-8 ဖြင့် ရိုက်ရန်
try:
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def run(cmd, cwd=None, check=True):
    """Local command — Windows တွင် MSYS path conversion ပိတ်သည်."""
    env = dict(os.environ)
    if os.name == "nt":
        env["MSYS_NO_PATHCONV"] = "1"
    print("  $", " ".join(cmd) if isinstance(cmd, list) else cmd)
    r = subprocess.run(cmd, shell=isinstance(cmd, str), cwd=cwd, env=env,
                       capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        print("    [output]", (r.stderr or r.stdout or "")[-1500:])
        sys.exit(f"[FAIL] command exited {r.returncode}")
    return r


def git(args, cwd=None, check=True):
    return run(["git"] + args, cwd=cwd, check=check).stdout.strip()


def ensure_paramiko():
    try:
        import paramiko
        return paramiko
    except ImportError:
        print("    ⚠ paramiko not installed - installing with pip...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "paramiko"])
        import paramiko
        return paramiko


def ssh_connect(host, password, tries=3):
    paramiko = ensure_paramiko()
    last = None
    for attempt in range(1, tries + 1):
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        try:
            client.connect(host, username=SSH_USER, password=password, timeout=25,
                           look_for_keys=True, allow_agent=True)
            return client
        except paramiko.ssh_exception.AuthenticationException as e:
            # paramiko 5.x: when the server allows only publickey, password auth is
            # rejected at transport level.  Our VPS allows password login, so the
            # real cause is almost always a locked/expired root account or a policy
            # that only permits publickey.  Show that clearly instead of a wrong
            # password hint.
            print(f"       ⚠️  SSH auth rejected by server: {e}")
            sys.exit(f"[FAIL] SSH authentication failed for {SSH_USER}@{host} - check the root password")
        except Exception as e:  # network hiccup / server still booting
            last = e
            client.close()
            if attempt == tries:
                break
            print(f"    ⚠ SSH connection failed ({e}) — retry {attempt}/{tries} in 5s…")
            time.sleep(5)
    sys.exit(f"[FAIL] could not connect to {SSH_USER}@{host}: {last}")


def ssh_exec(client, cmd, timeout=1800):
    _, out, err = client.exec_command(cmd, timeout=timeout)
    out_s = out.read().decode("utf-8", "replace")
    err_s = err.read().decode("utf-8", "replace")
    code = out.channel.recv_exit_status()
    return code, out_s, err_s


def sftp_put(host, password, local_path, remote_path, tries=3):
    paramiko = ensure_paramiko()
    last = None
    for attempt in range(1, tries + 1):
        try:
            # ⚠️ bare Transport က channel ဖွင့်ရာတွင် timeout ဖြစ်တတ်သည် — SSHClient မှ ရယူ
            _client = ssh_connect(host, password)
            t = _client.get_transport()
            t._umtk_client = _client
            sftp = paramiko.SFTPClient.from_transport(t)
            try:
                sftp.put(local_path, remote_path)
                size = sftp.stat(remote_path).st_size
                print(f"       ✓ {remote_path} ({size / 1024 / 1024:.1f} MB)")
                return
            finally:
                sftp.close()
                t.close()
        except Exception as e:
            last = e
            print(f"       ⚠ upload failed ({e}) — retry {attempt}/{tries} in {attempt * 5}s…")
            time.sleep(attempt * 5)
    raise last


def sftp_put_text(host, password, local_path, remote_path, tries=3):
    """shell script များအတွက် — CRLF ဖြစ်နေလျှင် LF သို့ ပြောင်းပြီးမှ တင်
    (Linux bash က CRLF ကို မ နားလည် — \"$'\\r': command not found\")"""
    with open(local_path, "rb") as f:
        data = f.read().replace(b"\r\n", b"\n")
    paramiko = ensure_paramiko()
    last = None
    for attempt in range(1, tries + 1):
        try:
            # ⚠️ bare Transport က channel ဖွင့်ရာတွင် timeout ဖြစ်တတ်သည် — SSHClient မှ ရယူ
            _client = ssh_connect(host, password)
            t = _client.get_transport()
            t._umtk_client = _client
            sftp = paramiko.SFTPClient.from_transport(t)
            try:
                with sftp.open(remote_path, "wb") as fo:
                    fo.write(data)
                print(f"       ✓ /root/{os.path.basename(remote_path)} ({len(data)} bytes, LF)")
                return
            finally:
                sftp.close()
                t.close()
        except Exception as e:
            last = e
            print(f"       ⚠ script upload failed ({e}) — retry {attempt}/{tries} in {attempt * 5}s…")
            time.sleep(attempt * 5)
    raise last


def make_password(n=24):
    """DB password — အက္ခရာ/ဂဏန်း သာ (URL-encode မလို · psql quote မလို)."""
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(n))


def copy_tree_with_skips(src_root, dst_root):
    """local project → temp repo (build artifact / secret / node_modules ကြွင်း မကူး)."""
    copied = 0
    for root, dirs, files in os.walk(src_root):
        rel = os.path.relpath(root, src_root).replace(os.sep, "/")
        rel = "" if rel == "." else rel
        dirs[:] = sorted(
            d for d in dirs
            if d not in SKIP_DIRS and (not d.startswith(".") or d == ".github")
        )
        for f in sorted(files):
            if f in SKIP_FILES or f.startswith(".env") and f != ".env.example":
                continue
            if f.endswith(SKIP_SUFFIX):
                continue
            src = os.path.join(root, f)
            if not os.path.isfile(src):
                continue
            dst = os.path.join(dst_root, *([rel] if rel else []), f)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            copied += 1
    return copied


def build_full_bundle(tmp):
    """Local folder မှ server ပေါ် တင်ရန် git bundle တစ်ခု ဆောက်သည် (history မလို)."""
    work = os.path.join(tmp, "work")
    os.makedirs(work, exist_ok=True)
    n = copy_tree_with_skips(LOCAL_ROOT, work)
    print(f"       ✓ copied {n} file(s) from {LOCAL_ROOT}")
    init = run(["git", "init", "-b", "master"], cwd=work, check=False)
    if init.returncode != 0:
        # git < 2.28 — -b flag မရ
        run(["git", "init"], cwd=work)
        run(["git", "checkout", "-b", "master"], cwd=work, check=False)
    run(["git", "config", "user.name", "UMTK Deploy"], cwd=work)
    run(["git", "config", "user.email", "deploy@umtkrealestate.com"], cwd=work)
    run(["git", "add", "-A"], cwd=work)
    run(["git", "commit", "-m", f"Provision snapshot {time.strftime('%Y-%m-%d %H:%M')}"], cwd=work)
    bundle = os.path.join(tmp, "app-full.bundle")
    git(["bundle", "create", bundle, "master"], cwd=work)
    print(f"       ✓ {os.path.basename(bundle)} ({os.path.getsize(bundle) / 1024 / 1024:.1f} MB)")
    return bundle, git(["rev-parse", "HEAD"], cwd=work)


def dns_points_here(domain, server_ip):
    """domain ၏ A record သည် ဒီ server ကို ညွှန်နေပြီးလား (SSL လုပ်နိုင်/မလုပ် ဆုံးဖြတ်ရန်)."""
    if not domain:
        return False
    try:
        infos = socket.getaddrinfo(domain, 80, proto=socket.IPPROTO_TCP)
    except Exception:
        return False
    ips = {i[4][0] for i in infos}
    return server_ip in ips


def main():
    ap = argparse.ArgumentParser(description="UMTK z.com full server provision")
    ap.add_argument("--server", default=HOST_DEFAULT, help=f"SSH server (default {HOST_DEFAULT})")
    ap.add_argument("--domain", default=os.environ.get("RE_DOMAIN", ""), help="site domain (optional)")
    ap.add_argument("--no-ssl", action="store_true", help="do not attempt Let's Encrypt SSL")
    ap.add_argument("--force", action="store_true", help="provision/repair even if the app is already installed")
    args = ap.parse_args()

    host = (args.server or "").strip() or HOST_DEFAULT
    password = os.environ.get("RE_ROOT_PASSWORD") or None
    if not password and "--key-auth" not in sys.argv:
        password = getpass.getpass(
            f"{SSH_USER}@{host} password (Enter = use the SSH key): ") or None

    print("=" * 62)
    print("  UMTK Real Estate — z.com Provision (empty server → running app)")
    print(f"  local folder : {LOCAL_ROOT}")
    print(f"  server       : {SSH_USER}@{host}")
    print("=" * 62)

    tmp = tempfile.mkdtemp(prefix="umtk-provision-")
    print(f"\n  temp work    : {tmp}")
    success = False
    db_pass = ""            # အသုံးပြုသူထံ တစ်ကြိမ်သာ ပြမည့် password (အသစ် ဖန်တီးခဲ့မှ)
    db_pass_fresh = False
    site_url = ""
    try:
        # ---------- [1/8] SSH + preflight ----------
        print("\n[1/8] Connecting + checking server...")
        client = ssh_connect(host, password)
        try:
            code, osr, _ = ssh_exec(client, "cat /etc/os-release 2>/dev/null | head -3", timeout=30)
            print("       " + " | ".join(l for l in osr.splitlines() if l.strip()))
            if "Ubuntu" not in osr and "Debian" not in osr:
                print("       [WARN] Ubuntu/Debian မဟုတ်ပါ — setup.sh က apt-get သုံးသဖြင့် ကျနိုင်သည်")

            _, free_mb, _ = ssh_exec(client, "df -Pm / | awk 'NR==2 {print $4}'", timeout=30)
            try:
                free = int(free_mb.strip() or 0)
            except ValueError:
                free = 0
            print(f"       disk free: {free} MB")
            if free and free < MIN_FREE_MB:
                print(f"       [WARN] disk နေရာ {MIN_FREE_MB} MB အောက် — build ကျနိုင်သည်")

            _, mem, _ = ssh_exec(client, "free -m | awk 'NR==2 {print $2}'", timeout=30)
            print(f"       RAM: {mem.strip()} MB")

            _, installed, _ = ssh_exec(
                client, f"test -d {APP_DIR}/.git && echo yes || echo no", timeout=30)
            already = installed.strip() == "yes"

            # ရှိပြီးသား config (reuse — password/domain အသစ် မ ဖန်တီးရ)
            _, envdump, _ = ssh_exec(
                client,
                f"test -f {APP_DIR}/server/.env && grep -E '^(SITE_URL|DATABASE_URL)=' {APP_DIR}/server/.env || true",
                timeout=30)
            existing_url = ""
            existing_site = ""
            for line in envdump.splitlines():
                if line.startswith("DATABASE_URL="):
                    existing_url = line.split("=", 1)[1].strip()
                elif line.startswith("SITE_URL="):
                    existing_site = line.split("=", 1)[1].strip()

            _, health, _ = ssh_exec(
                client, "curl -fsS --max-time 3 http://127.0.0.1:3001/api/health 2>/dev/null || echo DOWN",
                timeout=30)
            app_up = "DOWN" not in health

            if already and app_up and not args.force:
                print("\n  ℹ️  ဒီ server ပေါ်တွင် app ရှိပြီး အလုပ်လုပ်နေပါပြီ — provision မလို။")
                print("     · ကုဒ် update + restart → deploy/update-zcom.bat")
                print("     · ပြန်တင် (rollback)     → deploy/rollback-zcom.bat")
                print("     · ပြုပြင်ရန် အတင်း run    → deploy/provision-zcom.bat --force")
                success = True
                return
            if already:
                print("       → app ရှိပြီးသားသို့ မတက်ပါ/--force — **repair** အဖြစ် ဆက်လုပ်သည်")
                print("         (.env ထဲက password/domain ကို မဖျက် · ရှိပြီးသားကို ပြန်သုံး)")

            # ---- DB password: ရှိပြီးသား DATABASE_URL ရှိလျှင် မဖန်တီး (မပြောင်း) ----
            if existing_url:
                db_pass = ""
                print("       → PostgreSQL password: ရှိပြီးသား .env အတိုင်း (အသစ် မ ဖန်တီး)")
            else:
                db_pass = make_password()
                db_pass_fresh = True
                print("       → PostgreSQL password: random အသစ် (အဆုံးတွင် တစ်ကြိမ် ပြမည်)")

            # ---- domain: --domain > existing SITE_URL > default ----
            domain = args.domain.strip()
            if not domain:
                if existing_site:
                    domain = existing_site.replace("https://", "").replace("http://", "").strip("/").split("/")[0]
                    print(f"       → domain: ရှိပြီးသား config မှ {domain}")
                else:
                    domain = DEFAULT_DOMAIN
                    print(f"       → domain: default {domain} (DNS မညွှန်သေးလျှင် SSL ကို ကျော်မည်)")

            want_ssl = not args.no_ssl and dns_points_here(domain, host)
            if not args.no_ssl and not want_ssl:
                print(f"       → SSL: DNS က {host} ကို မ ညွှန်သေးသဖြင့် ကျော်သည် (certbot ကျမည်) — "
                      f"DNS ပျံ့ပြီးမှ provision-zcom.bat ပြန် run ပါ")
            elif want_ssl:
                print("       → SSL: DNS ကိုက်ညီသည် — Let's Encrypt ကြိုးစားမည် (best-effort)")

            site_url = f"https://{domain}" if want_ssl else f"http://{domain}"
        finally:
            client.close()

        # ---------- [2/8] base packages ----------
        print("\n[2/8] Installing base packages (git · rsync · curl · openssl)...")
        client = ssh_connect(host, password)
        try:
            code, out, err = ssh_exec(
                client,
                "export DEBIAN_FRONTEND=noninteractive; "
                "apt-get update -y >/dev/null 2>&1 || true; "
                "apt-get install -y --no-install-recommends git rsync curl ca-certificates openssl "
                "2>&1 | tail -3",
                timeout=900)
            print("       " + (out.strip().splitlines() or ["(no output)"])[-1])
            _, gv, _ = ssh_exec(client, "git --version 2>/dev/null || echo MISSING", timeout=30)
            if "MISSING" in gv:
                sys.exit("[FAIL] server ပေါ်တွင် git install မ ဖြစ်ပါ — apt-get update/install ကို လက်ဖြင့် စစ်ပါ")
            print(f"       ✓ {gv.strip()}")
        finally:
            client.close()

        # ---------- [3/8] local full bundle ----------
        print("\n[3/8] Building full app bundle from local files...")
        bundle, local_commit = build_full_bundle(tmp)
        print(f"       ✓ commit = {local_commit[:12]}")

        # ---------- [4/8] upload ----------
        print("\n[4/8] Uploading bundle + server scripts...")
        sftp_put(host, password, bundle, REMOTE_BUNDLE)
        for name in SERVER_SCRIPTS:
            local = os.path.join(SCRIPT_DIR, name)
            if not os.path.isfile(local):
                print(f"       [WARN] deploy/{name} မရှိ — ကျော်")
                continue
            sftp_put_text(host, password, local, f"/root/{name}")

        # ---------- [5/8] setup.sh ----------
        cmd = (f"chmod 755 /root/*.sh; bash /root/setup.sh --app-dir {APP_DIR} "
               f"--domain {domain} --bundle {REMOTE_BUNDLE}")
        if db_pass:
            cmd += f" --db-pass '{db_pass}'"
        if want_ssl:
            cmd += " --with-ssl"
        print("\n[5/8] Running setup.sh on server (10-25 min - do not close this window)...")
        print(f"  $ {cmd.replace(db_pass, '***') if db_pass else cmd}")
        client = ssh_connect(host, password)
        try:
            code, out, err = ssh_exec(client, cmd, timeout=3000)
            if out:
                print(out[-9000:])
            if err:
                print("[stderr]", err[-2000:])
            if code != 0:
                print("\n  [STOP] setup.sh က အပေါ်က အဆင့်တွင် ရပ်သွားသည် — အမှား စာသားကို ကြည့်ပါ")
                print("         • app မ တက်လျှင်:  pm2 logs re-app --lines 50 --nostream")
                print("         • ပြန်စမ်းရန်:  deploy/provision-zcom.bat (idempotent — .env မပျက်)")
                sys.exit(1)
        finally:
            client.close()

        # ---------- [6/8] verify ----------
        print("\n[6/8] Verifying the running app...")
        client = ssh_connect(host, password)
        try:
            _, st, _ = ssh_exec(client, "pm2 jlist 2>/dev/null | head -c 20000", timeout=60)
            online = '"name":"re-app"' in st.replace(" ", "") and '"status":"online"' in st.replace(" ", "")
            print(f"       pm2 re-app : {'online ✓' if online else 'NOT online ✗'}")
            _, hbody, _ = ssh_exec(
                client, "curl -fsS --max-time 5 http://127.0.0.1:3001/api/health || echo HEALTH_FAIL",
                timeout=45)
            health_ok = "HEALTH_FAIL" not in hbody and '"ok":true' in hbody
            print(f"       /api/health: {'OK ✓' if health_ok else 'FAIL ✗'}  {hbody.strip()[:90]}")
            _, nginx_t, _ = ssh_exec(client, "nginx -t 2>&1 | tail -2 || true", timeout=60)
            print("       " + " / ".join(l.strip() for l in nginx_t.splitlines() if l.strip())[:160])
            _, deployed, _ = ssh_exec(client, f"git -C {APP_DIR} rev-parse HEAD 2>/dev/null", timeout=30)
            print(f"       server code: {deployed.strip()[:12]} (local {local_commit[:12]})")
            if not (online and health_ok):
                print("\n  [STOP] app တက်/health မ ရ — အမှား အသေးစိတ်:")
                _, logs, _ = ssh_exec(client, "pm2 logs re-app --lines 40 --nostream 2>&1 | tail -40", timeout=90)
                print(logs[-3000:])
                sys.exit(1)
        finally:
            client.close()

        # ---------- [7/8] summary ----------
        print("\n[7/8] " + "=" * 55)
        print("  ✅ Provision complete — server တွင် app အလုပ်လုပ်နေပါပြီ")
        print("=" * 62)
        print(f"  Website     : {site_url}   (server ပေါ်: http://127.0.0.1:3001)")
        print(f"  Admin login : {site_url}/app")
        if db_pass_fresh:
            print("  ──────────────────────────────────────────────────────")
            print(f"  🔑 PostgreSQL password (ဤတစ်ကြိမ်သာ ပြသည် — မှတ်ထားပါ): {db_pass}")
            print("     server/.env → DATABASE_URL ထဲတွင် သိမ်းထားပြီး (URL-encoded)")
            print("  ──────────────────────────────────────────────────────")
        else:
            print("  🔑 PostgreSQL password: ရှိပြီးသား server/.env အတိုင်း (အသစ် မ ဖန်တီး)")
        print(f"  Root login  : {SSH_USER}@{host} (သင်ရိုက်ထည့်သည့် password)")
        if not want_ssl:
            print("  ⚠️  SSL : မတပ်ရသေးပါ — DNS ပျံ့ပြီးမှ provision-zcom.bat ပြန် run (သို့)")
            print(f"          ssh root@{host} \"certbot --nginx -d {domain} -d www.{domain} --redirect\"")

        # ---------- [8/8] next steps ----------
        print("\n[8/8] နောက်တစ်ကြိမ် ကုဒ် update လုပ်ရန်:")
        print("      deploy/update-zcom.bat   → deploy + **restart** (health စစ်ပြီး မတက်လျှင် ရပ်ပြသည်)")
        success = True
    finally:
        if success:
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            print(f"\n  temp work kept for debugging: {tmp}")


if __name__ == "__main__":
    main()
