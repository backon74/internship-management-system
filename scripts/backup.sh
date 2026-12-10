#!/usr/bin/env bash
# Logical backup of internship_management with mongodump (compressed, timestamped), as the user imsBackup.
#   npm run backup
# Keeps the newest 7 daily backups, and on Sundays also keeps a weekly copy (newest 4).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.scripts ] || { echo 'Run "npm run setup" first.'; exit 1; }
set -a; . ./.env; . ./.env.scripts; set +a

DB="${DB_NAME:-internship_management}"
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"

STAMP=$(date +"%Y-%m-%d_%H-%M-%S")
FILE="$BACKUP_DIR/daily/${DB}_${STAMP}.archive.gz"

echo "Backing up '$DB' ..."
# Written to a .part file first, so an interrupted backup can never be mistaken for a complete one.
trap 'rm -f "$FILE.part"' EXIT
mongodump --quiet --uri="$BACKUP_URI" --db="$DB" --gzip --archive="$FILE.part"
gzip -t "$FILE.part"
mv "$FILE.part" "$FILE"
chmod 600 "$FILE"
echo "Backup created and checked: $FILE ($(du -h "$FILE" | cut -f1 | tr -d ' '))"

if [ "$(date +%u)" = "7" ]; then
  cp -p "$FILE" "$BACKUP_DIR/weekly/"
  echo "Weekly copy saved."
fi

# Retention. find prints nothing for an empty folder, whereas "ls *.gz" would fail and stop the script.
keep() { # folder, number of backups to keep (the names sort by date)
  find "$1" -name '*.archive.gz' | sort -r | tail -n +"$(($2 + 1))" | while IFS= read -r old; do
    rm -f "$old"
    echo "Removed old backup: $old"
  done
}
keep "$BACKUP_DIR/daily" 7
keep "$BACKUP_DIR/weekly" 4

echo "Backups kept: $(find "$BACKUP_DIR/daily" -name '*.archive.gz' | wc -l | tr -d ' ') daily, $(find "$BACKUP_DIR/weekly" -name '*.archive.gz' | wc -l | tr -d ' ') weekly"
