#!/usr/bin/env bash
# Logical backup of internship_management with mongodump (compressed, timestamped).
# Usage:  ./scripts/backup.sh
# Keeps the newest 7 daily backups, and on Sundays also keeps a weekly copy (newest 4).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

DB="${DB_NAME:-internship_management}"
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"

STAMP=$(date +"%Y-%m-%d_%H-%M-%S")
FILE="$BACKUP_DIR/daily/${DB}_${STAMP}.archive.gz"

echo "Starting backup of database '$DB' ..."
mongodump --uri="$BACKUP_URI" --db="$DB" --gzip --archive="$FILE"
echo "Backup created: $FILE ($(du -h "$FILE" | cut -f1))"

# Weekly copy every Sunday (day 7)
if [ "$(date +%u)" = "7" ]; then
  cp "$FILE" "$BACKUP_DIR/weekly/"
  echo "Weekly copy saved to $BACKUP_DIR/weekly/"
fi

# Retention: 7 daily, 4 weekly
ls -1t "$BACKUP_DIR"/daily/*.archive.gz 2>/dev/null | tail -n +8 | while read -r old; do rm -f "$old"; echo "Removed old daily backup: $old"; done
ls -1t "$BACKUP_DIR"/weekly/*.archive.gz 2>/dev/null | tail -n +5 | while read -r old; do rm -f "$old"; echo "Removed old weekly backup: $old"; done

echo "Backups currently kept:"
ls -lh "$BACKUP_DIR"/daily "$BACKUP_DIR"/weekly
