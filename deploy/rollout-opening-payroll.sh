#!/usr/bin/env bash
# Update only XO’JA app; preserve all original documents, PostgreSQL and neighboring services.
set -euo pipefail
umask 077
cd /home/mono/xoja-factory
backup="backups/opening-payroll-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
cp compose.production.yaml "$backup/compose.before.yaml"
if [[ -f deploy/neighbors-before.json ]]; then cp deploy/neighbors-before.json "$backup/neighbors.previous.json"; fi
bash deploy/backup.sh > "$backup/database-backup.path"
docker compose -f compose.production.yaml exec -T app node -e "$(cat deploy/financial-snapshot.cjs)" > "$backup/financial.before.json"
python3 deploy/check-neighbors.py before > "$backup/neighbors.before.json"
stage=0
on_error(){
 trap - ERR
 if [[ $stage == 1 ]]; then
  new_documents=$(docker compose -f compose.production.yaml exec -T postgres psql -U xoja -d xoja_prod -At -c "SELECT (SELECT count(*) FROM operations WHERE kind IN ('opening','adjustment','debt_opening'))+(SELECT count(*) FROM payroll_entries)")
  if [[ "$new_documents" == 0 ]]; then
   cp "$backup/compose.before.yaml" compose.production.yaml
   docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
   echo 'XO’JA app rolled back. All data and additive migration preserved.'
  else
   echo 'New business records exist. Preserving the compatible new app and all data for investigation.'
  fi
 fi
 echo "Rollout stopped. Backup: $backup"
}
trap on_error ERR
# Back up BEFORE the candidate applies the additive schema migration.
docker compose -f compose.payroll-check.yaml up -d --no-build --wait --wait-timeout 90
schema_version=$(docker compose -f compose.production.yaml exec -T postgres psql -U xoja -d xoja_prod -At -c 'SELECT max(version) FROM schema_migrations')
[[ "$schema_version" == 4 ]]
docker compose -f compose.payroll-check.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/financial-snapshot.cjs)" < "$backup/financial.before.json"
cp compose.payroll-update.yaml compose.production.yaml
stage=1
docker compose -f compose.production.yaml up -d --no-deps --no-build --wait --wait-timeout 90 app
docker compose -f compose.production.yaml exec -T -e XOJA_VERIFY=1 app node -e "$(cat deploy/financial-snapshot.cjs)" < "$backup/financial.before.json"
curl --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 https://xoja-factory.uz/ > /dev/null
python3 deploy/check-neighbors.py
stage=2
trap - ERR
docker compose -f compose.payroll-check.yaml down
printf '%s\n' "$backup" > deploy/last-opening-payroll-rollout.path
echo "XO’JA opening inventory, old partner debts, recounts and wages deployed. Backup: $backup"
