#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /home/mono/xoja-factory
test -z "$(docker ps -aq --filter name=^xoja-factory-invoice-test-db$)"
test -z "$(ss -H -ltn 'sport = :3189')"
mkdir -p test-suite
tar -xzf xoja-invoice-tests-20261103.tar.gz -C test-suite
docker network create xoja-factory-invoice-tests > /dev/null
docker volume create xoja-factory-invoice-test-data > /dev/null
cleanup(){
 docker rm -f xoja-factory-invoice-browser-tests xoja-factory-invoice-unit-tests xoja-factory-invoice-test-db 2>/dev/null || true
 docker network rm xoja-factory-invoice-tests 2>/dev/null || true
 docker volume rm xoja-factory-invoice-test-data 2>/dev/null || true
}
trap cleanup ERR
docker run -d --name xoja-factory-invoice-test-db --network xoja-factory-invoice-tests --memory 512m --cpus 0.5 --pids-limit 128 --env-file config/invoice-test-postgres.env --mount type=volume,src=xoja-factory-invoice-test-data,dst=/var/lib/postgresql/data postgres:16-alpine -c shared_buffers=32MB -c max_connections=60 > /dev/null
ready=0
for attempt in $(seq 1 20); do
 if docker exec xoja-factory-invoice-test-db pg_isready -U xoja_test -d xoja_test >/dev/null 2>&1; then ready=1; break; fi
 sleep 1
done
test "$ready" = 1
python3 - <<'PY'
from pathlib import Path
config=dict(line.split('=',1) for line in Path('config/invoice-test-postgres.env').read_text().splitlines())
Path('config/invoice-test-run.env').write_text('\n'.join(['TEST_DATABASE_URL=postgresql://xoja_test:'+config['POSTGRES_PASSWORD']+'@xoja-factory-invoice-test-db:5432/xoja_test','E2E_HOST=0.0.0.0','E2E_ORIGIN=http://127.0.0.1:3103','']))
PY
chmod 600 config/invoice-test-run.env
docker run --rm --name xoja-factory-invoice-unit-tests --network xoja-factory-invoice-tests --memory 512m --cpus 0.75 --pids-limit 128 --read-only --tmpfs /tmp:size=64m --env-file config/invoice-test-run.env --mount type=bind,src=/home/mono/xoja-factory/test-suite/tests,dst=/app/tests,readonly xoja-factory-app:20261103-invoices sh -c 'node --test tests/*.test.cjs'
docker run -d --init --name xoja-factory-invoice-browser-tests --network xoja-factory-invoice-tests --memory 512m --cpus 0.75 --pids-limit 128 --read-only --tmpfs /tmp:size=64m --env-file config/invoice-test-run.env --publish 127.0.0.1:3189:3102 --mount type=bind,src=/home/mono/xoja-factory/test-suite/tests,dst=/app/tests,readonly xoja-factory-app:20261103-invoices node tests/e2e-server.cjs > /dev/null
trap - ERR
echo 'Isolated browser-test API starting on 127.0.0.1:3189; production data is not connected.'
