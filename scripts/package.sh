#!/usr/bin/env bash
# Builds the zip file to submit:  npm run package -- <group number>
# Contains every file tracked by Git plus a fresh database backup. Passwords (.env), node_modules and
# certificates are never included, because Git ignores them.
set -euo pipefail
cd "$(dirname "$0")/.."
GROUP="${1:-}"
[ -n "$GROUP" ] || { echo "Usage: npm run package -- <group number>"; exit 1; }
case "$GROUP" in *[!A-Za-z0-9_-]*) echo "Use only letters, digits, - and _ in the group number."; exit 1;; esac
if [ -n "$(git status --porcelain)" ]; then
  echo "You have changes that are not committed yet. Commit them first, so the zip matches GitHub."
  exit 1
fi

NAME="Group${GROUP}_COSC412_Internship_Management_System"
rm -rf "dist/$NAME" "dist/$NAME.zip"
mkdir -p "dist/$NAME"
git archive HEAD | tar -x -C "dist/$NAME"
bash scripts/backup.sh
mkdir -p "dist/$NAME/database/backup"
cp "$(find backups/daily -name '*.archive.gz' | sort | tail -1)" "dist/$NAME/database/backup/internship_management.archive.gz"
(cd dist && zip -qr "$NAME.zip" "$NAME")
rm -rf "dist/$NAME"
echo "Ready to submit: dist/$NAME.zip ($(du -h "dist/$NAME.zip" | cut -f1 | tr -d ' '))"
