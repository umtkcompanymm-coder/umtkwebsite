#!/usr/bin/env bash
# ============================================================
#  🗄 UMTK Real Estate — daily database + uploads backup runner
# ------------------------------------------------------------
#  ဘာကြောင့် — cron command line / cron environment ထဲတွင် DB password
#  (သို့) password ပါ connection URL မ ထည့်ရ။ Credential ကို root:root
#  mode 0600 ဖြစ်သော PostgreSQL password file မှသာ ဖတ်သည်။ ဖိုင် မ ရှိ /
#  ပိုင်ရှင် မ မှန် / permission ပို / symlink ဖြစ်လျှင် backup ကို ရပ်သည်
#  (fail-closed — default password သို့ မ ပြန်မကျရ)။
#
#  တပ်ဆင်သူ — deploy/setup.sh က /usr/local/sbin/umtk-realestate-backup
#  သို့ install လုပ်ပြီး /etc/cron.d/realestate-backup မှ ခေါ်သည်။
#  Config (password မ ပါ) — /etc/umtk-realestate/backup.conf (root:root 0600)
#  Credential file       — /etc/umtk-realestate/backup.pgpass (root:root 0600)
# ============================================================
set -euo pipefail
umask 077

CONFIG_FILE="${BACKUP_CONFIG:-/etc/umtk-realestate/backup.conf}"
if [[ -e "$CONFIG_FILE" || -L "$CONFIG_FILE" ]]; then
  [[ -f "$CONFIG_FILE" && ! -L "$CONFIG_FILE" ]] || {
    echo "[backup-daily] ERROR: backup config must be a regular, non-symlink file: $CONFIG_FILE" >&2
    exit 1
  }
  # Config contains paths/user/database/retention only — never a password.
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
fi

BACKUP_DIR="${BACKUP_DIR:-/opt/realestate-backups}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-reapp}"
DB_NAME="${DB_NAME:-realestate_db}"
UPLOAD_DIR="${UPLOAD_DIR:-/opt/realestate/server/uploads}"
BACKUP_PGPASS_FILE="${BACKUP_PGPASS_FILE:-/etc/umtk-realestate/backup.pgpass}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
PG_DUMP_BIN="${PG_DUMP_BIN:-pg_dump}"
RSYNC_BIN="${RSYNC_BIN:-rsync}"

die() {
  echo "[backup-daily] ERROR: $*" >&2
  exit 1
}

# Fail closed before touching pg_dump if the protected credential file is not safe.
validate_credential_file() {
  local file="$1"
  [[ -n "$file" ]] || die "backup credential file path is empty"
  [[ ! -L "$file" ]] || die "backup credential file must not be a symlink: $file"
  [[ -f "$file" ]] || die "backup credential file is missing or not a regular file: $file"
  [[ -s "$file" ]] || die "backup credential file is empty: $file"
  local meta uid gid mode
  meta="$(stat -c '%u:%g:%a' "$file" 2>/dev/null)" || die "cannot inspect backup credential file: $file"
  IFS=: read -r uid gid mode <<< "$meta"
  [[ "$uid" == "0" && "$gid" == "0" ]] || die "backup credential file must be owned by root:root: $file"
  if (( (8#$mode & 8#077) != 0 )); then
    die "backup credential file permissions must be 0600 (group/world access denied): $file"
  fi
}

validate_credential_file "$BACKUP_PGPASS_FILE"
[[ "${EUID:-1}" -eq 0 ]] || die "backup runner must run as root"

command -v "$PG_DUMP_BIN" >/dev/null 2>&1 || die "pg_dump is not installed"
command -v "$RSYNC_BIN" >/dev/null 2>&1 || die "rsync is not installed"
[[ -d "$BACKUP_DIR" && ! -L "$BACKUP_DIR" ]] || die "backup directory is missing or is a symlink: $BACKUP_DIR"
[[ -d "$UPLOAD_DIR" && ! -L "$UPLOAD_DIR" ]] || die "uploads directory is missing or is a symlink: $UPLOAD_DIR"
[[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || die "RETENTION_DAYS must be a number"

# Explicitly select the protected credential file and clear inherited password overrides.
unset PGPASSWORD PGSERVICE PGUSER PGDATABASE PGPORT PGHOST
export PGPASSFILE="$BACKUP_PGPASS_FILE"

STAMP="$(date -u +%Y-%m-%d)"
FINAL_DUMP="$BACKUP_DIR/db-${STAMP}.dump"
TMP_DUMP="$BACKUP_DIR/.db-${STAMP}.dump.tmp.$$"
cleanup_tmp() { rm -f "$TMP_DUMP" 2>/dev/null || true; }
trap cleanup_tmp EXIT

# Never log the connection URL or credential contents.
if ! "$PG_DUMP_BIN" -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -F c -f "$TMP_DUMP"; then
  die "pg_dump failed (credential file or database unavailable)"
fi
chmod 600 "$TMP_DUMP"
mv -f "$TMP_DUMP" "$FINAL_DUMP"
trap - EXIT
chmod 600 "$FINAL_DUMP"
echo "[backup-daily] database backup complete: $FINAL_DUMP"

# Retention: regular dump files only; never follow symlinks.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'db-*.dump*' -mtime "+$RETENTION_DAYS" -delete

mkdir -p "$BACKUP_DIR/uploads"
if ! "$RSYNC_BIN" -a --delete "$UPLOAD_DIR/" "$BACKUP_DIR/uploads/"; then
  die "uploads backup failed"
fi
echo "[backup-daily] uploads backup complete: $BACKUP_DIR/uploads"
