#!/usr/bin/env bash
# Scoped to xoja-factory.uz. Existing virtual hosts and certificates are preserved.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo: sudo bash /home/mono/xoja-factory/deploy/connect-domain.sh'; exit 1; }
project=/home/mono/xoja-factory
site=/etc/nginx/sites-available/xoja-factory.uz
link=/etc/nginx/sites-enabled/xoja-factory.uz
certs=$project/acme/config/live/xoja-factory.uz
[[ -d "$project" ]] && [[ -f "$project/compose.production.yaml" ]] || exit 1
curl --fail --silent http://127.0.0.1:3187/ > /dev/null
resolved=$(getent ahostsv4 xoja-factory.uz | awk '{print $1}' | sort -u || true)
if ! grep -qx '185.207.251.185' <<< "$resolved"; then echo 'DNS is not ready: xoja-factory.uz must resolve to 185.207.251.185. No Nginx changes made.'; exit 1; fi
nginx -t
if [[ -e "$site" ]] && ! grep -q '# XOJA_FACTORY_MANAGED' "$site"; then
  echo "Refusing to replace an unrelated file: $site"; exit 1
fi
if [[ -L "$link" ]] && [[ $(readlink "$link") != "$site" ]]; then
  echo 'Refusing to replace an unrelated site link'; exit 1
fi
backup=$project/backups/nginx-$(date -u +%Y%m%dT%H%M%SZ)
install -d -m 700 "$backup"
tar -czf "$backup/config-before.tar.gz" -C /etc nginx
find /etc/nginx -type f ! -path "$site" -exec sha256sum {} + | sort > "$backup/unrelated.before.sha256"
had_site=0
if [[ -f "$site" ]]; then cp -a "$site" "$backup/site.before"; had_site=1; fi
rollback(){
  if [[ $had_site == 1 ]]; then cp -a "$backup/site.before" "$site"; else rm -f "$site" "$link"; fi
  nginx -t && systemctl reload nginx
}
trap 'echo "Domain setup failed; restoring only XO’JA virtual host"; rollback' ERR
install -d -m 755 "$project/acme/www/.well-known/acme-challenge"
install -d -m 700 "$project/acme/config" "$project/acme/work" "$project/acme/logs"
if [[ ! -s "$certs/fullchain.pem" ]]; then
cat > "$site" <<'NGINX'
# XOJA_FACTORY_MANAGED
server {
    listen 80;
    listen [::]:80;
    server_name xoja-factory.uz www.xoja-factory.uz;
    location ^~ /.well-known/acme-challenge/ {
        root /home/mono/xoja-factory/acme/www;
        default_type text/plain;
        try_files $uri =404;
    }
    location / { return 503; }
}
NGINX
ln -sfn "$site" "$link"
nginx -t
systemctl reload nginx
certbot certonly --non-interactive --agree-tos --register-unsafely-without-email \
  --webroot -w "$project/acme/www" -d xoja-factory.uz -d www.xoja-factory.uz --cert-name xoja-factory.uz \
  --config-dir "$project/acme/config" --work-dir "$project/acme/work" --logs-dir "$project/acme/logs"
fi
cat > "$site" <<'NGINX'
# XOJA_FACTORY_MANAGED
server {
    listen 80;
    listen [::]:80;
    server_name xoja-factory.uz www.xoja-factory.uz;
    location ^~ /.well-known/acme-challenge/ {
        root /home/mono/xoja-factory/acme/www;
        default_type text/plain;
        try_files $uri =404;
    }
    location / { return 301 https://xoja-factory.uz$request_uri; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name xoja-factory.uz www.xoja-factory.uz;
    ssl_certificate /home/mono/xoja-factory/acme/config/live/xoja-factory.uz/fullchain.pem;
    ssl_certificate_key /home/mono/xoja-factory/acme/config/live/xoja-factory.uz/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:XOJA_TLS:10m;
    ssl_session_timeout 1d;
    if ($host = www.xoja-factory.uz) { return 301 https://xoja-factory.uz$request_uri; }
    server_tokens off;
    client_max_body_size 1m;
    add_header Strict-Transport-Security "max-age=15552000" always;
    access_log /var/log/nginx/xoja-factory.access.log;
    error_log /var/log/nginx/xoja-factory.error.log;
    location / {
        proxy_pass http://127.0.0.1:3187;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
    location = /sw.js {
        proxy_pass http://127.0.0.1:3187;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }
}
NGINX
ln -sfn "$site" "$link"
nginx -t
find /etc/nginx -type f ! -path "$site" -exec sha256sum {} + | sort > "$backup/unrelated.after.sha256"
diff -u "$backup/unrelated.before.sha256" "$backup/unrelated.after.sha256"
systemctl reload nginx
curl --fail --silent --show-error --retry 6 --retry-all-errors --retry-delay 1 --resolve xoja-factory.uz:443:127.0.0.1 https://xoja-factory.uz/ > /dev/null
cat > /etc/cron.d/xoja-factory-cert-renew <<'CRON'
# XOJA_FACTORY_MANAGED — only the dedicated XO’JA ACME configuration
23 4 * * * root /usr/bin/certbot renew --quiet --config-dir /home/mono/xoja-factory/acme/config --work-dir /home/mono/xoja-factory/acme/work --logs-dir /home/mono/xoja-factory/acme/logs --deploy-hook '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx'
CRON
chmod 644 /etc/cron.d/xoja-factory-cert-renew
trap - ERR
echo 'XO’JA HTTPS enabled; unrelated Nginx files are unchanged.'
