#!/usr/bin/env bash
# Switch only XO’JA app after validating candidate against the existing financial state.
set -euo pipefail
umask 077
cd /home/mono/xoja-factory
backup="backups/invoices-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
cp compose.production.yaml "$backup/compose.before.yaml"
bash deploy/backup.sh > "$backup/database-backup.path"
docker compose -f compose.production.yaml exec -T app node -e "$(cat deploy/financial-snapshot.cjs)" > "$backup/financial.before.json"
docker compose -f compose.invoice-check.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/financial-snapshot.cjs)" < "$backup/financial.before.json"
cp deploy/neighbors-before.json "$backup/neighbors.previous.json"
python3 deploy/check-neighbors.py before > "$backup/neighbors.before.json"
stage=0
rollback(){
 trap - ERR
 if [[ $stage == 1 ]]; then
  new_documents=$(docker compose -f compose.production.yaml exec -T postgres psql -U xoja -d xoja_prod -At -c "SELECT count(*) FROM operations WHERE data ? 'lines'")
  if [[ $new_documents == 0 ]]; then
   cp "$backup/compose.before.yaml" compose.production.yaml
   docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
   echo 'XO’JA app rolled back. Database and other projects preserved.'
  else
   echo 'New invoice documents already exist. Preserving the compatible new app and all data for investigation.'
  fi
 fi
}
trap rollback ERR
cp compose.invoice-update.yaml compose.production.yaml
stage=1
docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
docker compose -f compose.production.yaml exec -T app node apps/api/dist/ensure-materials.js
docker compose -f compose.production.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/financial-snapshot.cjs)" < "$backup/financial.before.json"
curl --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 https://xoja-factory.uz/ > /dev/null
python3 deploy/check-neighbors.py
stage=2
trap - ERR
docker compose -f compose.invoice-check.yaml down
printf '%s\n' "$backup" > deploy/last-invoice-rollout.path
echo "XO’JA invoices deployed. Backup and financial snapshot: $backup"
