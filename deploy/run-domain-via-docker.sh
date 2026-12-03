#!/usr/bin/env bash
# Use the existing Docker administrator access, with a read-only host root and scoped writable mounts.
set -euo pipefail
docker run --rm --user 0 --network host --pid host --read-only \
  --cap-drop ALL --cap-add SYS_CHROOT --cap-add DAC_OVERRIDE --cap-add CHOWN \
  --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add NET_BIND_SERVICE \
  --mount type=bind,src=/,dst=/host,readonly \
  --mount type=bind,src=/etc/nginx,dst=/host/etc/nginx \
  --mount type=bind,src=/var/log/nginx,dst=/host/var/log/nginx \
  --mount type=bind,src=/run/nginx.pid,dst=/host/run/nginx.pid \
  --mount type=bind,src=/etc/cron.d,dst=/host/etc/cron.d \
  --mount type=bind,src=/home/mono/xoja-factory,dst=/host/home/mono/xoja-factory \
  --mount type=bind,src=/tmp,dst=/host/tmp \
  --entrypoint /usr/sbin/chroot xoja-factory-app:20261029 \
  /host /bin/bash /home/mono/xoja-factory/deploy/connect-domain.sh
