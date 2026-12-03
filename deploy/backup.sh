#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /home/mono/xoja-factory
mkdir -p backups/database
backup="backups/database/xoja-$(date -u +%Y%m%dT%H%M%SZ).dump"
[[ ! -e "$backup" ]] || { echo 'Backup already exists'; exit 1; }
temp=$(mktemp backups/database/.backup.XXXXXX)
trap 'rm -f "$temp"' EXIT
docker compose -f compose.production.yaml exec -T postgres pg_dump -U xoja -d xoja_prod -Fc > "$temp"
test -s "$temp"
docker compose -f compose.production.yaml exec -T postgres pg_restore --list < "$temp" > /dev/null
mv "$temp" "$backup"
echo "$backup"
