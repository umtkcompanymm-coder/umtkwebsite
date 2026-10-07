#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — One-Click Rollback (Windows → z.com server)
#
# Deploy ကျရှုံးလျင် / site ပြဿနာ တက်လျင် — deploy မတိုင်မီ ယူထားတဲ့
# restore point သို့ ခလုတ်တစ်ချက် (double-click deploy/rollback-zcom.bat) ပြန်တင်သည်:
#
#   [1] server ပေါ်က restore point စာရင်း ဆွဲ (index.tsv)
#   [2] ယူလိုသည့် restore point + mode ရွေး (code သာ | code+database | +uploads)
#   [3] 'ROLLBACK' ဟု ရိုက်၍ အတည်ပြု
#   [4] bash /root/rollback.sh ... ကို run (server ပေါ် အလိုအလျောက် safety
#       snapshot ယူပြီး — code ပြန် ↔ DB/uploads ပြန် ↔ build ↔ pm2 ↔ health check)
#   [5] server commit + site health ပြန်စစ် → ရလဒ် ပြ
#
# Usage (Windows — double-click rollback-zcom.bat, or):
#   set RE_ROOT_PASSWORD=yourpassword
#   python deploy/rollback-zcom.py
#
#   --list                 restore point စာရင်း ပြရုံ (မလုပ်ပါ)
#   --id ID                restore point ရွေး (ဥပမာ 20261005T120000Z_a1b2c3d)
#   --with-db              database ပါ ပြန်တင် (ထိုနောက်ပိုင်း ဒေတာ ဆုံးရှုံးမည်)
#   --with-uploads         uploads/ ဖိုင်များပါ ပြန်တင်
#   --mode MODE            code | code+db | code+uploads | code+db+uploads
#                          (BAT က အဆင့် ၁ တွင် ရွေးထားပြီးသား — ထပ်မေးမြန်းခြင်း မလုပ်)
#   --yes                  စစ်ချက် မေးခြင်း ကျော် (script/automation အတွက်)
#   --refresh-scripts      /root/ ပေါ်က rollback.sh + deploy-snapshot.sh ကို
#                          local version ဖြင့် အသစ်လုပ် (ပြီးလျင် ရပ်)
#   --server IP            SSH server (default 118.27.151.191)
#
# Password resolution order: RE_ROOT_PASSWORD env var → getpass prompt.
# ============================================================
import getpass
import os
import subprocess
import sys
import time
import urllib.request
import ssl

HOST_DEFAULT = "118.27.151.191"
VALID_MODES = ("code", "code+db", "code+uploads", "code+db+uploads")
USER = "root"
APP_DIR = "/opt/realestate"
BACKUP_ROOT = "/opt/realestate-backups"
SITE_URL = "https://umtkrealestate.com"

# Windows console က cp1252 ဖြင့် ✓ — စသည် Unicode မရိုက်နိုင် — UTF-8 ဖြင့် ရိုက်ရန်
try:
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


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


def sftp_put_text(host, password, local_path, remote_path):
    """shell script များအတွက် — CRLF ဖြစ်နေလျှင် LF သို့ ပြောင်းပြီးမှ တင်
    (Linux bash က CRLF ကို မ နားလည် — "$'\r': command not found")"""
    with open(local_path, "rb") as f:
        data = f.read().replace(b"\r\n", b"\n")
    paramiko = ensure_paramiko()
    t = paramiko.Transport((host, 22))
    try:
        t.connect(username=USER, password=password)
        sftp = paramiko.SFTPClient.from_transport(t)
        try:
            with sftp.open(remote_path, "wb") as fo:
                fo.write(data)
            return sftp.stat(remote_path).st_size
        finally:
            sftp.close()
    finally:
        t.close()


def ssh_run(host, password, cmd, timeout=1800):
    """Remote command → (exit_code, stdout, stderr)"""
    paramiko = ensure_paramiko()
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(host, username=USER, password=password, timeout=20,
                   look_for_keys=False, allow_agent=False)
    try:
        _, out, err = client.exec_command(cmd, timeout=timeout)
        o = out.read().decode("utf-8", "replace")
        e = err.read().decode("utf-8", "replace")
        return out.channel.recv_exit_status(), o, e
    finally:
        client.close()


SERVER_SCRIPTS = ["rollback.sh", "deploy-snapshot.sh", "update.sh"]


def refresh_server_scripts(host, password, force=False):
    """local deploy/*.sh ကို server /root/ သို့ တင် (bootstrap — မရှိလျှင်/အတင်း)"""
    here = os.path.dirname(os.path.abspath(__file__))
    if not force:
        rc, out, _ = ssh_run(host, password, "test -f /root/rollback.sh && test -f /root/deploy-snapshot.sh", timeout=30)
        if rc == 0:
            return True
        print("  ℹ️  server ပေါ်တွင် rollback.sh မရှိသေး — local မှ တင်နေသည် (bootstrap)")
    ok = True
    for name in SERVER_SCRIPTS:
        local = os.path.join(here, name)
        if not os.path.isfile(local):
            print(f"       [WARN] deploy/{name} မရှိ — ကျော်")
            continue
        try:
            size = sftp_put_text(host, password, local, f"/root/{name}")
            print(f"       ✓ /root/{name} ({size} bytes, LF)")
        except Exception as e:
            print(f"       [WARN] {name} တင် မရ: {e}")
            ok = False
    ssh_run(host, password, "chmod 755 /root/rollback.sh /root/deploy-snapshot.sh /root/update.sh", timeout=30)
    return ok


def read_points(host, password):
    """server ပေါ်က restore point စာရင်း (newest first) → list[dict]"""
    rc, out, err = ssh_run(host, password, f"cat {BACKUP_ROOT}/deploy/index.tsv", timeout=60)
    if rc != 0 or not out.strip():
        return []
    def _int(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            return 0

    rows = []
    for line in out.replace("\r", "").splitlines():
        parts = line.split("\t")
        if len(parts) < 8 or parts[0] in ("id", ""):
            continue
        rows.append({
            "id": parts[0], "kind": parts[1], "created": parts[2],
            "prev": parts[3], "new": parts[4],
            "db_bytes": _int(parts[5]), "up_files": _int(parts[6]),
            "up_bytes": _int(parts[7]),
        })
    rows.reverse()   # index.tsv = အနောက်ဆုံး အပေါ် → newest first
    return rows


def server_commit(host, password):
    rc, out, _ = ssh_run(host, password, f"git -C {APP_DIR} rev-parse HEAD", timeout=60)
    return out.strip().splitlines()[-1].strip() if rc == 0 and out.strip() else ""


def mb(n):
    return f"{n / 1048576:.0f} MB" if n else "—"


def show_points(points, cur, mark_recommended=True):
    print(f"  လက်ရှိ server code : {cur[:12] or '?'}")
    print()
    print(f"  {'#':<3} {'restore point':<38} {'kind':<13} {'created (UTC)':<20} {'code→':<9} {'was':<9} {'db':<8} uploads")
    print("  " + "─" * 108)
    rec = None
    if mark_recommended:
        for p in points:
            if p["kind"] == "deploy":
                rec = p["id"]
                break
    for i, p in enumerate(points, 1):
        tag = []
        if p["id"] == rec:
            tag.append("★ recommended")
        if p["prev"] and p["prev"] == cur:
            tag.append("⏺ လက်ရှိ code နှင့် တူ")
        print(f"  {i:<3} {p['id']:<38} {p['kind']:<13} {p['created']:<20} "
              f"{p['prev'][:7]:<9} {(p['new'][:7] or '—'):<9} {mb(p['db_bytes']):<8} {p['up_files']} ဖိုင်"
              + ("   " + " · ".join(tag) if tag else ""))
    print()
    print("  ℹ️  'code→' = ထို restore point သို့ ပြန်တင်လျှင် ရောက်မည့် commit")
    print("      'was'   = ထို restore point ယူချိန် လည်ပတ်နေသေး code")
    print("      ★ = အကြံပြု (နောက်ဆုံး deploy မတိုင်မီ အခြေအနေ)")
    print()


def health_ok(attempts=6):
    ctx = ssl.create_default_context()
    for i in range(attempts):
        try:
            with urllib.request.urlopen(f"{SITE_URL}/api/health", timeout=15, context=ctx) as r:
                body = r.read().decode("utf-8", "replace")
                print(f"       ✓ {SITE_URL}/api/health → HTTP {r.status} {body[:70]}")
                return True
        except Exception as e:
            print(f"       … health မ ရသေး ({i + 1}/{attempts}): {e}")
            time.sleep(5)
    return False


def main():
    args = sys.argv[1:]
    do_list = "--list" in args
    do_yes = "--yes" in args or "-y" in args
    with_db = "--with-db" in args
    with_uploads = "--with-uploads" in args
    do_verify = "--no-verify" not in args
    host = HOST_DEFAULT
    point_id = None
    mode_arg = None
    for i, a in enumerate(args):
        if a == "--server" and i + 1 < len(args):
            host = args[i + 1].strip() or HOST_DEFAULT
        elif a == "--id" and i + 1 < len(args):
            point_id = args[i + 1].strip()
        elif a == "--mode" and i + 1 < len(args):
            mode_arg = args[i + 1].strip()
    # mode စစ်ခြင်း — server ချိတ်မီ / password မေးမီ (မှားနည်းနဲ့ အချိန်မကုန်စေရ)
    if mode_arg and mode_arg not in VALID_MODES:
        sys.exit(f"[FAIL] --mode မမှန်ပါ: '{mode_arg}' — {' | '.join(VALID_MODES)}")

    print("=" * 60)
    print("  UMTK Real Estate — One-Click Rollback")
    print(f"  server : {USER}@{host}")
    print("=" * 60)

    password = os.environ.get("RE_ROOT_PASSWORD")
    if not password:
        password = getpass.getpass(f"{USER}@{host} password: ")
    if not password:
        sys.exit("[FAIL] root password မရှိ")

    if "--refresh-scripts" in args:
        print("\n  server script refresh (rollback.sh · deploy-snapshot.sh · update.sh)...")
        ok = refresh_server_scripts(host, password, force=True)
        sys.exit(0 if ok else 1)

    # ---------- [1] restore point စာရင်း ----------
    print("\n[1/5] server ပေါ်က restore point စာရင်း ဆွဲနေသည်...")
    try:
        cur = server_commit(host, password)
        points = read_points(host, password)
    except Exception as e:
        sys.exit(f"[FAIL] server သို့ ဆက်သွယ် မရ: {e}")

    if not points:
        print("  (restore point မရှိသေး — deploy တစ်ကြိမ် run ရင် update.sh က အလိုအလျောက် ယူမည်)")
        sys.exit(1)

    show_points(points, cur)
    if do_list:
        sys.exit(0)

    # ---------- [2] ရွေး ----------
    target = None
    if point_id:
        target = next((p for p in points if p["id"] == point_id), None)
        if target is None:
            sys.exit(f"[FAIL] restore point မတွေ့: {point_id}")
    else:
        rec_index = 1
        for i, p in enumerate(points, 1):
            if p["kind"] == "deploy":
                rec_index = i
                break
        if sys.stdin.isatty():
            try:
                ans = input(f"  မည်သည့် restore point သို့ ပြန်တင်မလဲ? [{rec_index}]: ").strip()
            except (EOFError, KeyboardInterrupt):
                sys.exit("  → ပယ်ဖျက်လိုက်သည်")
            if not ans:
                ans = str(rec_index)
            if ans.isdigit() and 1 <= int(ans) <= len(points):
                target = points[int(ans) - 1]
            else:
                target = next((p for p in points if p["id"] == ans), None)
            if target is None:
                sys.exit(f"[FAIL] ရွေးချယ်မှု မမှန်ပါ: {ans}")
        else:
            sys.exit("  [FAIL] non-interactive — --id <restore point> ပေးပါ (သို့) --list ဖြင့် ကြည့်ပါ")

    # mode — အစဉ်းအလိုက် — flags > --mode (BAT) > interactive prompt > code သာ
    mode = None
    if with_db and with_uploads:
        mode = "code+db+uploads"
    elif with_db:
        mode = "code+db"
    elif with_uploads:
        mode = "code+uploads"
    if mode_arg:
        mode = mode_arg          # အထက်တွင် (သို့မဟုတ် parse အဆင့်) စစ်ပြီးသား — ဒီမှာ ထပ်စစ်စရာ မလို
    if mode is None and not do_yes and sys.stdin.isatty():
        print("  mode ရွေးပါ:")
        print("    [1] code သာ — ဒေတာ မထိ (အန္တရာယ် အနည်းဆုံး · deploy bug ပြန်ပြင်)")
        print("    [2] code + database — database ကို restore point အချိန်သို့ ပြန်တင်")
        print("    [3] code + database + uploads — ပုံ/ဖိုင်များပါ ပြန်တင်")
        try:
            ans = input("  ရွေး [1]: ").strip() or "1"
        except (EOFError, KeyboardInterrupt):
            sys.exit("  → ပယ်ဖျက်လိုက်သည်")
        mode = {"1": "code", "2": "code+db", "3": "code+db+uploads"}.get(ans, "code")
    if mode is None:
        mode = "code"

    remote_flags = ""
    if mode in ("code+db", "code+db+uploads"):
        remote_flags += " --with-db"
    if mode == "code+db+uploads":
        remote_flags += " --with-uploads"

    print("\n" + "=" * 60)
    print(f"  restore point : {target['id']}")
    print(f"                (kind={target['kind']} · {target['created']})")
    print(f"  code          : {cur[:12] or '?'}  →  {target['prev'][:12] or '?'}")
    print(f"  mode          : {mode}")
    if "db" in mode:
        print("  ⚠️  database ကို ထို အချိန်သို့ ပြန်တင်မည် — ထိုနောက်ပိုင်း ဒေတာ ဆုံးရှုံးမည်")
    if "uploads" in mode:
        print("  ⚠️  uploads/ ကို ထို အချိန်သို့ ပြန်တင်မည်")
    print("=" * 60)

    if not do_yes:
        if not sys.stdin.isatty():
            sys.exit("  [FAIL] non-interactive — --yes ဖြင့် run ပါ")
        try:
            ans = input("\n  ဆက်လုပ်ရန် 'ROLLBACK' ဟု ရိုက်ပါ (ပယ်ဖျက်ရန် Enter): ").strip()
        except (EOFError, KeyboardInterrupt):
            sys.exit("  → ပယ်ဖျက်လိုက်သည်")
        if ans != "ROLLBACK":
            sys.exit("  → ပယ်ဖျက်လိုက်သည်")

    # ---------- [3] ဆက်သွယ်မှု + server scripts ရှိမှု ----------
    print("\n[2/5] server ပေါ်က script များ စစ်နေသည်...")
    refresh_server_scripts(host, password, force=False)

    # ---------- [4] rollback run ----------
    print(f"\n[3/5] rollback run — bash /root/rollback.sh --id {target['id']}{remote_flags} --yes")
    print("       (code ပြန် · build · pm2 · health check — 2-6 min ကြာနိုင်သည်...)")
    try:
        rc, out, err = ssh_run(host, password,
                               f"bash /root/rollback.sh --id {target['id']}{remote_flags} --yes",
                               timeout=2400)
    except Exception as e:
        sys.exit(f"[FAIL] rollback ဆက်သွယ်မှု ကျရှုံး: {e}")
    if out:
        print(out[-5000:])
    if err:
        print("[stderr]", err[-3000:])
    if rc != 0:
        print("\n  [FAIL] rollback ကျရှုံး — အောက်ပါ log ကို ဖတ်ပါ (server ပေါ်: bash /root/rollback.sh --list)")
        sys.exit(1)

    # ---------- [5] verify ----------
    print("\n[4/5] ရလဒ် စစ်နေသည် (server commit)...")
    new_cur = server_commit(host, password)
    want = target["prev"]
    print(f"       ရည်ရွယ် = {want[:12]}")
    print(f"       server = {new_cur[:12]}")
    ok = bool(want) and new_cur == want
    print("       ✓ code ကိုက်ညီ" if ok else "       ⚠️  code မ ကိုက်ညီ — server ပေါ် ကိုယ်တိုင် စစ်ပါ")

    healthy = True
    if do_verify:
        print("\n[5/5] site health check...")
        healthy = health_ok()
        if not healthy:
            print("       [WARN] health မ အောင် — pm2 logs re-app --lines 60 --nostream")

    print("\n" + "=" * 60)
    if ok and (not do_verify or healthy):
        print("  ✅ Rollback ပြီးမြောက်")
    else:
        print("  ⚠️  Rollback ပြီး — သို့သော် စစ်ဆေးချက် တစ်ခု မ အောင် (အထက်က log ကို ကြည့်ပါ)")
    print(f"     code : {new_cur[:12]}  ·  mode: {mode}")
    print("     undo : ထို output ထဲက 'undo' command (pre-rollback snapshot သို့ ပြန်)")
    print("=" * 60)


if __name__ == "__main__":
    main()
