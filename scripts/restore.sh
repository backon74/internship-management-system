#!/usr/bin/env bash
# Restores a backup made by backup.sh with mongorestore, as the user imsBackup.
#   npm run restore                                  list the available backups
#   npm run restore -- <archive-file>                restore the whole database
#   npm run restore -- <archive-file> applications   restore only one collection
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.scripts ] || { echo 'Run "npm run setup" first.'; exit 1; }
set -a; . ./.env; . ./.env.scripts; set +a

ARCHIVE="${1:-}"
COLLECTION="${2:-}"
DB="${DB_NAME:-internship_management}"

if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  if [ -n "$ARCHIVE" ]; then echo "File not found: $ARCHIVE"; fi
  echo "Usage: npm run restore -- <archive-file> [collection]"
  echo "Available backups, newest first:"
  find backups -name '*.archive.gz' 2>/dev/null | sort -r || true
  if [ -z "$ARCHIVE" ]; then exit 0; else exit 1; fi
fi

if [ -n "$COLLECTION" ]; then NS="$DB.$COLLECTION"; else NS="$DB.*"; fi
echo "Restoring '$NS' from $ARCHIVE ..."
# --drop replaces the current collection with the saved one, including its validator and indexes
mongorestore --quiet --uri="$BACKUP_URI" --gzip --archive="$ARCHIVE" --nsInclude="$NS" --drop
echo "Restore finished."
