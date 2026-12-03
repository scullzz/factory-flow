#!/usr/bin/env bash
# Read-only report release. Recreate only XO’JA app; leave the DB and other projects running.
set -euo pipefail
umask 077
cd /home/mono/xoja-factory
backup="backups/reconciliation-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
cp compose.production.yaml "$backup/compose.before.yaml"
if [[ -f deploy/neighbors-before.json ]]; then cp deploy/neighbors-before.json "$backup/neighbors.previous.json"; fi
bash deploy/backup.sh > "$backup/database-backup.path"
docker compose -f compose.production.yaml exec -T app node -e "$(cat deploy/reconciliation-snapshot.cjs)" > "$backup/financial.before.json"
python3 deploy/check-neighbors.py before > "$backup/neighbors.before.json"
stage=0
rollback(){
 trap - ERR
 if [[ $stage == 1 ]]; then
  cp "$backup/compose.before.yaml" compose.production.yaml
  docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
  echo 'Restored prior compatible XO’JA app. All database records preserved.'
 fi
 echo "Report rollout stopped. Backup: $backup"
}
trap rollback ERR
docker compose -f compose.reconciliation-check.yaml up -d --no-build --wait --wait-timeout 90
docker compose -f compose.reconciliation-check.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/reconciliation-snapshot.cjs)" < "$backup/financial.before.json"
cp compose.reconciliation-update.yaml compose.production.yaml
stage=1
docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
docker compose -f compose.production.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/reconciliation-snapshot.cjs)" < "$backup/financial.before.json"
curl --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 https://xoja-factory.uz/ > /dev/null
python3 deploy/check-neighbors.py
stage=2
trap - ERR
docker compose -f compose.reconciliation-check.yaml down
printf '%s\n' "$backup" > deploy/last-reconciliation-rollout.path
echo "XO’JA monthly stock and partner reconciliation deployed. Backup: $backup"
