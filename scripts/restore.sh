#!/usr/bin/env bash
# Restores a backup made by backup.sh with mongorestore.
# Usage:
#   ./scripts/restore.sh <archive-file>                  restore the whole database
#   ./scripts/restore.sh <archive-file> applications     restore only one collection
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

ARCHIVE="${1:-}"
COLLECTION="${2:-}"
DB="${DB_NAME:-internship_management}"

if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Usage: ./scripts/restore.sh <archive-file> [collection]"
  echo "Available backups:"; ls -1t ./backups/daily/*.archive.gz 2>/dev/null || echo "  none"
  exit 1
fi

if [ -n "$COLLECTION" ]; then NS="$DB.$COLLECTION"; else NS="$DB.*"; fi

echo "Restoring '$NS' from $ARCHIVE ..."
# --drop replaces the current collection with the backed-up version (validators and indexes included)
mongorestore --uri="$BACKUP_URI" --gzip --archive="$ARCHIVE" --nsInclude="$NS" --drop
echo "Restore finished."
