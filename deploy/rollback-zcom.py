#!/usr/bin/env python3
# ============================================================
# UMTK Real Estate — One-Click Rollback (Windows → z.com server)
#
# Deploy ကျရှုံးလျင် / site ပြဿနာ တက်လျင် — deploy မတိုင်မီ ယူထားတဲ့
# restore point သို့ ခလုတ်တစ်ချက် (double-click deploy/rollback-zcom.bat) ပြန်တင်သည်:
#
#   [1] server ပေါ်က restore point စာရင်း ဆွဲ (index.tsv)
#   [2] ယူလိုသည့် restore point + mode ရွေး (code သာ | code+database | +uploads)
#   [3] 'ROLLBACK' ဟု ရိုက်၍ အတည်ပြု (မ ရိုက်ဘဲ Enter/အခြား စာသား ရိုက်လျှင် **ဘာမှ မ လုပ်** —
#       exit 0 · server ဘက် လုံးဝ မ ထိ · .bat က [FAIL] မ ပြ — ၂၀၂၆-၁၀-၀၇ တိုင်ချက်)
#   [4] bash /root/rollback.sh ... ကို run (server ပေါ် အလိုအလျောက် safety
#       snapshot ယူပြီး — code ပြန် ↔ DB/uploads ပြန် ↔ build ↔ systemd ↔ health check)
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
#   --snapshot-test        restore point မ ရှိလျှင် deploy-snapshot.sh ကို တကယ် run ၍
#                          ဖန်တီးကြည့် (DB dump — ဒေတာ မ ထိ) → အမှား အတိအကျ မြင်ရသည်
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

# ============================================================
#  🙅 အသုံးပြုသူ ကိုယ်တိုင် ပယ်ဖျက်ခြင်း (cancel) — **failure မ ဟုတ်**
# ------------------------------------------------------------
#  ဖြစ်ခဲ့သည် (2026-10-07 အသုံးပြုသူ တိုင်ချက်) — 'ROLLBACK' ဟု မ ရိုက်မိဘဲ Enter (သို့)
#  အခြား စာသား ရိုက်လိုက်လျှင် ဤ script သည် exit code **1** ဖြင့် ဆုံးသဖြင့်
#  rollback-zcom.bat က "[FAIL] Rollback failed or aborted" ကို ပေါ်စေသည်။
#  အမှန်က **ဘာမှ မ လုပ်ခြင်း** (server ဘက် လုံးဝ မ ထိ) ဖြစ်သဖြင့် အသုံးပြုသူက
#  ကျရှုံးသည်ဟု ထင်ရသည်။ ယခု — cancel လမ်းကြောင်း အားလုံး ရှင်းလင်းသည့်
#  စာသား + **exit 0** ဖြင့် ဆုံးသည် (failure မ ဟုတ်)။
# ============================================================
ROLLBACK_WORD = "ROLLBACK"


def confirm_rollback(answer):
    """'ROLLBACK' အတည်ပြုချက် — စာလုံး အကြီး/အသေး + ပိုလျှံ ကွက်လပ် သည်းခံသည်။

    (မြန်မာ keyboard ဖြင့် ရိုက်မိလျှင် မ ကိုက်နိုင် — main() က ရိုက်ထားသည့်
    စာသားကို ပြန်ပြ၍ English keyboard ဖြင့် ရိုက်ရန် လမ်းညွှန်ပေးသည်)
    """
    return str(answer or "").strip().upper() == ROLLBACK_WORD


def cancel(reason=""):
    """အသုံးပြုသူ ကိုယ်တိုင် ပယ်ဖျက်ခြင်း — ရှင်းလင်းစွာ ပြပြီး **exit 0** ဖြင့် ဆုံးသည်
    (failure မ ဟုတ်သဖြင့် .bat က [FAIL] မ ပေါ်ရ — server ဘက် ဘာမှ မ ထိပါ)။"""
    if reason:
        print(f"\n  {reason}")
    print("  → ပယ်ဖျက်လိုက်သည် — server ဘက် ဘာမှ မ လုပ်ပါ (restore point/ကုဒ်/ဒေတာ ယခင် အတိုင်း)")
    sys.exit(0)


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
    # ⚠️ bare Transport က channel ဖွင့်ရာတွင် timeout ဖြစ်တတ်သည် — SSHClient မှ ရယူ
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(host, username=USER, password=password, timeout=20,
                   look_for_keys=True, allow_agent=True)
    t = client.get_transport()
    t._umtk_client = client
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


def ssh_run(host, password, cmd, timeout=1800):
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


def preflight(host, password):
    """server ပေါ် အခြေအနေ တစ်ချက်တည်း ဖတ် (restore point မ တွေ့လျှင် **အကြောင်းရင်း** ပြရန်)

    ဤစစ်ဆေးမှု မရှိလျှင် — server ပေါ်တွင် snapshot script မရှိ / update.sh အဟောင်း ဖြစ်နေသည့်
    အခြေအနေကို "restore point မရှိသေး" ဟု အလုံးစုံ တူညီသော စာသားဖြင့်သာ ပြသသဖြင့်
    အသုံးပြုသူသည် အကြောင်းရင်း သိရန် လမ်းမရှိ (rollback-zcom.bat ကို ထပ်ခါတလဲလဲ နှိပ်နေခဲ့).
    """
    probe = "; ".join([
        "printf 'rollback_sh=%s\\n' \"$(test -f /root/rollback.sh && echo yes || echo no)\"",
        "printf 'snapshot_sh=%s\\n' \"$(test -f /root/deploy-snapshot.sh && echo yes || echo no)\"",
        f"printf 'repo_snapshot_sh=%s\\n' \"$(test -f {APP_DIR}/deploy/deploy-snapshot.sh && echo yes || echo no)\"",
        "printf 'update_sh=%s\\n' \"$(test -f /root/update.sh && echo yes || echo no)\"",
        f"printf 'update_has_snapshot=%s\\n' \"$(grep -c deploy-snapshot /root/update.sh 2>/dev/null || echo 0)\"",
        f"printf 'backup_root=%s\\n' \"$(test -d {BACKUP_ROOT} && echo yes || echo no)\"",
        f"printf 'index_tsv=%s\\n' \"$(test -s {BACKUP_ROOT}/deploy/index.tsv && echo yes || echo no)\"",
        f"printf 'snap_dirs=%s\\n' \"$(ls -1d {BACKUP_ROOT}/deploy/*/ 2>/dev/null | wc -l | tr -d ' ')\"",
        f"printf 'disk_free_kb=%s\\n' \"$(df -Pk {BACKUP_ROOT} 2>/dev/null | awk 'NR==2{{print $4}}')\"",
        # ⚠️ deploy-snapshot.sh ၏ 1) အဆင့်များ ကျရှုံးတတ်သည့် အကြောင်းရင်းများကို ကြိုတင် စစ်
        # (restore point မ ရှိရင် ဤအချက်များသာ ကျန်သည့် ဖြစ်နိုင်ခြေ ရှိသည်)
        "printf 'pg_dump=%s\\n' \"$(command -v pg_dump >/dev/null 2>&1 && echo yes || echo no)\"",
        "printf 'rsync=%s\\n' \"$(command -v rsync >/dev/null 2>&1 && echo yes || echo no)\"",
        f"printf 'env_file=%s\\n' \"$(test -f {APP_DIR}/server/.env && echo yes || echo no)\"",
        f"printf 'db_url_in_env=%s\\n' \"$(grep -c '^[[:space:]]*DATABASE_URL=' {APP_DIR}/server/.env 2>/dev/null || echo 0)\"",
        f"printf 'snapshot_syntax=%s\\n' \"$(bash -n {APP_DIR}/deploy/deploy-snapshot.sh 2>/dev/null; bash -n /root/deploy-snapshot.sh 2>/dev/null; echo $?)\"",
        f"printf 'backup_size_kb=%s\\n' \"$(du -sk {BACKUP_ROOT} 2>/dev/null | awk '{{print $1}}')\"",
        f"printf 'commit=%s\\n' \"$(git -C {APP_DIR} rev-parse --short HEAD 2>/dev/null)\"",
        f"printf 'head_date=%s\\n' \"$(git -C {APP_DIR} log -1 --format=%cd --date=format:'%Y-%m-%d %H:%M' 2>/dev/null)\"",
        f"printf 'git_log=%s\\n' \"$(git -C {APP_DIR} log --oneline -4 2>/dev/null | tr '\\n' '|' | cut -c1-220)\"",
        f"printf 'last_event=%s\\n' \"$(tail -1 {BACKUP_ROOT}/deploy/events.tsv 2>/dev/null | tr '\\t' ' ' | cut -c1-160)\"",
    ])
    try:
        rc, out, err = ssh_run(host, password, probe, timeout=60)
    except Exception as e:
        return {"probe_error": str(e)}
    info = {"probe_rc": str(rc)}
    for line in out.replace("\r", "").splitlines():
        if "=" in line and not line.startswith("printf"):
            k, v = line.split("=", 1)
            info[k.strip()] = v.strip()
    if err.strip():
        info["probe_stderr"] = err.strip().splitlines()[0][:160]
    return info


def snapshot_test(host, password):
    """server ပေါ်တွင် **တကယ်** restore point တစ်ခု ဖန်တီးကြည့်သည် (ဖြစ်ပေါ်နေသည့် အမှား အတိအကျ သိရန်)

    deploy-snapshot.sh သည် ဖတ်ရုံသာ — DB dump (pg_dump) နှင့် uploads/ ၏ hardlink snapshot
    ယူသည် (လက်ရှိ ဒေတာ/ကုဒ်ကို မ ထိ။ hardlink သဖြင့် နေရာ အနည်းငယ်သာ ယူသည်)။
    deploy တိုင်း မတိုင်မီ အလိုအလျောက် ယူသည့် အလုပ်ကိုပင် ဖြစ်သဖြင့် ထူးဆန်းသည့် အပြောင်းအလဲ မ ရှိ။

    @returns {(int, str, str)} (rc, stdout, stderr)
    """
    print("\n  🛟 restore point ဖန်တီးကြည့်နေသည် (deploy-snapshot.sh --kind manual)...")
    print("      (DB dump + uploads hardlink snapshot — လက်ရှိ ဒေတာ/ကုဒ်ကို မ ထိပါ)")
    rc, out, err = ssh_run(
        host, password,
        "KEEP=1 bash /root/deploy-snapshot.sh --kind manual --note 'rollback-zcom.py diagnostic'",
        timeout=900,
    )
    if err:
        print(err[-2500:])
    if out:
        print(out[-1200:])
    snap = [ln.strip() for ln in out.replace("\r", "").splitlines() if ln.strip()]
    snap_id = os.path.basename(snap[-1]) if snap else ""
    if rc == 0 and snap_id:
        print(f"  ✓ restore point ဖန်တီးပြီ — {snap_id}")
        print("     → ယခု rollback-zcom.bat ကို ပြန်နှိပ်လျှင် restore point စာရင်း ပေါ်မည်")
    else:
        print(f"  ❌ restore point ဖန်တီးခြင်း ကျရှုံး (exit {rc}) — အထက်က အမှား စာသားက ့အကြောင်းရင်း ဖြစ်သည်")
        print("     (များသောအားဖြင့် — disk နေရာ မ လုံလောက် · pg_dump မ ရှိ · DATABASE_URL မ တွေ့)")
    return rc, out, err


def explain_no_points(info):
    """restore point မ ရှိသည့် **အကြောင်းရင်း** + လုပ်နိုင်သည့် အဆင့်များ"""
    print("  ❌ restore point တစ်ခုမှ မ တွေ့ပါ — rollback လုပ်ရန် ပြန်တင်စရာ အခြေအနေ မ ရှိပါ။")
    print()
    print("  အကြောင်းရင်း စစ်ဆေးချက်:")
    def line(label, val, bad=False):
        mark = "⚠️ " if bad else "· "
        print(f"    {mark}{label}: {val}")
    if info.get("snapshot_sh") == "no" and info.get("repo_snapshot_sh") == "no":
        line("deploy-snapshot.sh (restore point ဖန်တီးသည့် script)", "server ပေါ်တွင် မရှိ", bad=True)
    else:
        line("deploy-snapshot.sh", "ရှိသည်")
    if info.get("update_has_snapshot") in ("0", ""):
        line("server /root/update.sh", "restore point အဆင့် မ ပါသော အဟောင်း version", bad=True)
    else:
        line("server /root/update.sh", "restore point အဆင့် ပါသည်")
    line("restore point ဖိုဒါ", f"{info.get('snap_dirs', '?')} ခု")
    line("index.tsv (စာရင်း)", "ရှိသည်" if info.get("index_tsv") == "yes" else "မရှိ/ဗလာ", bad=info.get("index_tsv") != "yes")
    if info.get("commit"):
        line("server code", f"{info['commit']}" + (f"  (commit ရက်စွဲ: {info['head_date']})" if info.get("head_date") else ""))
    # ⚠️ restore point တစ်ခုမှ မ ဖန်တီးရခြင်း၏ အဖြစ်များဆုံး အကြောင်းရင်းများ — deploy-snapshot.sh
    # ၏ ကန့်သတ်ချက် (disk 512MB အောက် → die) · pg_dump မ ရှိ · DATABASE_URL မ တွေ့
    try:
        free_mb = int(info.get("disk_free_kb") or 0) // 1024
    except ValueError:
        free_mb = 0
    if free_mb:
        line("disk နေရာ ကျန် (backup ဖိုဒါ)", f"{free_mb} MB" + ("  (deploy-snapshot.sh က 512MB အောက်လျှင် ရပ်)" if free_mb < 512 else ""),
             bad=free_mb < 512)
    if info.get("backup_size_kb"):
        try:
            line("backup ဖိုဒါ အရွယ်အစား", f"{int(info['backup_size_kb']) // 1024} MB")
        except ValueError:
            pass
    if info.get("pg_dump") == "no":
        line("pg_dump", "မ ရှိ — DB dump မ လုပ်နိုင် (deploy 1/6 တွင် ရပ်မည်)", bad=True)
    else:
        line("pg_dump", "ရှိသည်")
    if info.get("env_file") == "no" or info.get("db_url_in_env") in ("0", ""):
        line("DATABASE_URL", f"{APP_DIR}/server/.env တွင် မ တွေ့ — deploy 1/6 ရပ်", bad=True)
    else:
        line("DATABASE_URL", "ရှိသည်")
    if info.get("rsync") == "no":
        line("rsync", "မ ရှိ — uploads snapshot ကျော်မည် (သတိပေးချက်သာ)", bad=True)
    if info.get("snapshot_syntax") not in (None, "0"):
        line("deploy-snapshot.sh syntax", "bash -n ကျရှုံး — script ဖိုင် ပျက်နေသည်", bad=True)
    if info.get("last_event"):
        line("နောက်ဆုံး deploy/rollback မှတ်တမ်း", info["last_event"])
    if info.get("probe_error"):
        line("စစ်ဆေးမှု အမှား", info["probe_error"], bad=True)
    print()
    # 💡 အဓိက သံသယ — စစ်ဆေးချက်များမှ ထောက်ပြသည် (အသုံးပြုသူကို အမြန်ဆုံး လမ်းပြရန်)
    if info.get("snapshot_sh") != "no" and info.get("update_has_snapshot") not in ("0", "") and info.get("index_tsv") != "yes":
        print("  💡 သံသယ (အဓိက): restore point ဖန်တီးသည့် script များ ရှိပါသော်လည်း တစ်ခါမှ မ ဖန်တီးနိုင်ခဲ့ —")
        print("     → deploy များ update.sh ၏ **1/6 (restore point)** အဆင့်တွင် ကျရှုံးနေခဲ့သည်ဟု ဆို၏")
        if info.get("head_date"):
            print(f"     → server ပေါ် ကုဒ်သည် {info['head_date']} ရက်စွဲ commit တွင် ရပ်နေသည်")
        print("     → အမှား အတိအကျ သိရန် — `--snapshot-test` (သို့) အောက်က prompt ဖြင့် တကယ် run ကြည့်နိုင်")
        print()
    if info.get("git_log"):
        print("  server ပေါ် ရှိသည့် commit များ (အနောက်ဆုံး ၄):")
        for i, c in enumerate(info["git_log"].split("|")):
            if c.strip():
                print(f"    {'→' if i == 0 else ' '} {c.strip()}")
        print()
    print("  ဘယ်လို ဆက်လုပ်မလဲ:")
    print("   ① restore point အသစ် ဖန်တီးရန် — deploy/update-zcom.bat ကို တစ်ကြိမ် run ပါ")
    print("      (deploy တိုင်း မတိုင်မီ အလိုအလျောက် restore point ယူသည် → ထိုနောက် rollback ရနိုင်)")
    print("      deploy ကို ကိုယ်တိုင် စမ်းရန် — rollback-zcom.bat --snapshot-test (DB dump အပါ၊ ဒေတာ မ ထိ)")
    print("   ② အခု ချက်ချင်း ပြန်တင်လိုလျှင် — server တွင် ကိုယ်တိုင် (code သာ):")
    if info.get("git_log"):
        prev = [c for c in info["git_log"].split("|") if c.strip()]
        prev_sha = prev[1].split()[0] if len(prev) > 1 else "<prev-sha>"
    else:
        prev_sha = "<prev-sha>"
    print(f"        cd {APP_DIR} && git log --oneline -5")
    print(f"        git reset --hard {prev_sha}")
    print(f"        cd {APP_DIR}/client && npm run build && systemctl restart re-app@3001")
    print("      (ထိုနောက် deploy/update-zcom.bat ဖြင့် တစ်ကြိမ် deploy လုပ်လျှင် restore point ပါ ရောက်မည်)")
    print()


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
    # 🛟 restore point မ ရှိလျှင် အကြောင်းရင်း ဖော်ထုတ်ရန် — deploy-snapshot.sh ကို တကယ် run ကြည့်သည်
    do_snapshot_test = "--snapshot-test" in args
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

    password = os.environ.get("RE_ROOT_PASSWORD") or None
    if not password and "--key-auth" not in sys.argv:
        password = getpass.getpass(
            f"{USER}@{host} password (Enter = use the SSH key): ") or None

    if "--refresh-scripts" in args:
        print("\n  server script refresh (rollback.sh · deploy-snapshot.sh · update.sh)...")
        ok = refresh_server_scripts(host, password, force=True)
        sys.exit(0 if ok else 1)

    # ---------- [1] server scripts (bootstrap — ⚠️ စာရင်း **မဆွဲမီ**) ----------
    # ⚠️ မူလ bug — ဤ refresh သည် အရင် [2/5] တွင်သာ ဖြစ်သဖြင့် scripts မရှိသေးသည့် (သို့)
    # အဟောင်း ဖြစ်နေသည့် server ပေါ်တွင် [1/5] က "restore point မရှိသေး" ဖြင့် ချက်ချင်း
    # ရပ်သွားသည် — script refresh (bootstrap) အဆင့်သို့ လုံးဝ မ‌ ရောက်တော့ပါ (ထို့ကြောင့်
    # အသုံးပြုသူသည် ဘာကြောင့် ကျရှုံးသည်ကို မ‌ သိနိုင်)။
    print("\n[1/5] server ပေါ်က script များ စစ်/refresh လုပ်နေသည်...")
    try:
        refresh_server_scripts(host, password, force=False)
    except Exception as e:
        sys.exit(f"[FAIL] server သို့ ဆက်သွယ် မရ: {e}")

    # ---------- [2] restore point စာရင်း ----------
    print("\n[2/5] server ပေါ်က restore point စာရင်း ဆွဲနေသည်...")
    try:
        cur = server_commit(host, password)
        points = read_points(host, password)
        if not points:
            # bootstrap က ဖိုင် အသစ် တင်လိုက်ပြီးမှ တစ်ခါ ထပ် စမ်း (server ပေါ် update.sh အသစ်)
            points = read_points(host, password)
    except Exception as e:
        sys.exit(f"[FAIL] server သို့ ဆက်သွယ် မရ: {e}")

    if not points:
        # မူလက ဤနေရာတွင် "deploy တစ်ကြိမ် run ရင် update.sh က ယူမည်" ဆိုသည့် စာသားသာ ပြသည် —
        # အမှန်တကယ် အကြောင်းရင်း (snapshot script မရှိ · update.sh အဟောင်း · 1/6 ကျရှုံး) ကို
        # မပြသဖြင့် အသုံးပြုသူ ထပ်ခါတလဲလဲ နှိပ်နေခဲ့ရသည်။ ယခု server ပေါ် အခြေအနေ ကို စစ်၍ ပြသည်။
        print("  (restore point မရှိသေး — အကြောင်းရင်း စစ်နေသည်...)")
        explain_no_points(preflight(host, password))
        if not do_list:
            # 🛟 "ဘာကြောင့် မ ဖန်တီးနိုင်ခဲ့သလဲ" ကို အသေအချာ သိရန် — တကယ် ဖန်တီးကြည့်နိုင်သည်
            # (deploy တိုင်း မတိုင်မီ ယူသည့် အလုပ်ကိုပင် — DB dump + uploads hardlink၊ ဒေတာ မ ထိ)
            want_test = do_snapshot_test
            if not want_test and sys.stdin.isatty():
                try:
                    ans = input("  🛟 အခု restore point တစ်ခု ဖန်တီးကြည့်မလား? (DB dump — ဒေတာ မ ထိ) [y/N]: ").strip().lower()
                except (EOFError, KeyboardInterrupt):
                    ans = ""
                want_test = ans in ("y", "yes", "1")
            if want_test:
                try:
                    snapshot_test(host, password)
                    points = read_points(host, password)
                except Exception as e:
                    print(f"  [WARN] snapshot စမ်းသပ်မှု ဆက်သွယ်ချင်း ကျရှုံး: {e}")
        if not points:
            print("\n  ⚠️  ပြန်တင်ရန် restore point လုံးဝ မ ရှိသဖြင့် ဆက်လုပ်၍ မ ရပါ —")
            print("      အထက်က အကြောင်းရင်း/လမ်းညွှန် ကို ဖတ်ပါ (server ဘက် ဘာမှ မ ပြောင်း)")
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
                cancel()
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
            cancel()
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
            ans = input(f"\n  ဆက်လုပ်ရန် {ROLLBACK_WORD} ဟု ရိုက်ပါ (English keyboard · အကြီး/အသေး ရ) — ပယ်ဖျက်ရန် Enter: ").strip()
        except (EOFError, KeyboardInterrupt):
            cancel()
        if not confirm_rollback(ans):
            cancel(
                f"⚠️  '{ans}' ဟု ရိုက်ထားသည် — {ROLLBACK_WORD} နှင့် မ ကိုက်သဖြင့် မ လုပ်ပါ"
                " (English keyboard ဖြင့် ရိုက်ရန်)"
            )

    # ---------- [3] rollback run ----------
    print(f"\n[3/5] rollback run — bash /root/rollback.sh --id {target['id']}{remote_flags} --yes")
    print("       (code ပြန် · build · systemd · health check — 2-6 min ကြာနိုင်သည်...)")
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
    # (server commit ဖတ်ရန် ချိတ်ဆက်မှု ကျရှုံးလျှင် — အထက်တွင် ၄ ကြိမ် အောင်ပြီးသား)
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
            print("       [WARN] health မ အောင် — journalctl -u re-app@3001 -n 80 --no-pager")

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
