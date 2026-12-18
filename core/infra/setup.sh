#!/usr/bin/env bash
# Sets up (or repairs) the tools of core/infra on the server: run as root in /opt/dashapp-infra, as often as you like.
# It makes what is missing and leaves the rest: .env (passwords), swap, containers, Nginx, the certificate, and
# SonarQube's own admin password and scanner token. It changes nothing of DashApp itself.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
CERT_EMAIL=${CERT_EMAIL:-ops@dashapp.cloud}
rand() { openssl rand -base64 96 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
have() { grep -q "^$1=" .env; }

touch .env
have REDIS_PASSWORD || echo "REDIS_PASSWORD=$(rand 40)" >> .env
have REDIS_UI_PASSWORD || echo "REDIS_UI_PASSWORD=$(rand 24)" >> .env
have SONAR_DB_PASSWORD || echo "SONAR_DB_PASSWORD=$(rand 40)" >> .env
# SonarQube asks for upper and lower case, a digit and a sign.
have SONAR_ADMIN_PASSWORD || echo "SONAR_ADMIN_PASSWORD=$(rand 22)-Aa7" >> .env
# shellcheck disable=SC1091
. ./.env

# The server has no swap of its own; SonarQube's analysis is the one thing here with peaks.
if [ -z "$(swapon --show --noheadings)" ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  printf 'vm.swappiness=10\n' > /etc/sysctl.d/60-dashapp-infra.conf
  sysctl -q --system >/dev/null
fi
# SonarQube's search engine needs at least this much.
[ "$(sysctl -n vm.max_map_count)" -ge 262144 ] || { echo 'vm.max_map_count=262144' >> /etc/sysctl.d/60-dashapp-infra.conf; sysctl -q --system >/dev/null; }

# Readable by the container's redis user, in a folder only root can open.
cat > redis.conf <<CONF
requirepass $REDIS_PASSWORD
maxmemory 256mb
maxmemory-policy allkeys-lru
appendonly no
save ""
CONF
chmod 644 redis.conf
docker compose up -d --remove-orphans

printf 'dashapp:%s\n' "$(openssl passwd -apr1 "$REDIS_UI_PASSWORD")" > /etc/nginx/.htpasswd-redis
chown root:www-data /etc/nginx/.htpasswd-redis && chmod 640 /etc/nginx/.htpasswd-redis
if [ ! -f /etc/letsencrypt/live/infra.dashapp.cloud/fullchain.pem ]; then
  certbot certonly --webroot -w /var/www/certbot --key-type ecdsa --non-interactive --agree-tos -m "$CERT_EMAIL" \
    --cert-name infra.dashapp.cloud -d redis.dashapp.cloud -d sonarqube.dashapp.cloud
fi
umask 022
install -m 644 nginx/infra.conf /etc/nginx/sites-available/dashapp-infra.conf
ln -sf /etc/nginx/sites-available/dashapp-infra.conf /etc/nginx/sites-enabled/dashapp-infra.conf
if ! nginx -t 2>/tmp/nginx-infra.log; then
  cat /tmp/nginx-infra.log >&2
  rm -f /etc/nginx/sites-enabled/dashapp-infra.conf   # DashApp keeps running with its own config
  exit 1
fi
systemctl reload nginx
umask 077

api=http://127.0.0.1:9200/api
for _ in $(seq 1 90); do
  curl -fsS -m 5 "$api/system/status" 2>/dev/null | grep -q '"UP"' && break
  sleep 5
done
curl -fsS "$api/system/status" | grep -q '"UP"' || { echo "SonarQube did not start" >&2; exit 1; }
valid() { curl -fsS -u "$1:$2" "$api/authentication/validate" | grep -q '"valid":true'; }
if ! valid admin "$SONAR_ADMIN_PASSWORD"; then
  curl -fsS -u admin:admin -X POST "$api/users/change_password" --data-urlencode login=admin \
    --data-urlencode previousPassword=admin --data-urlencode "password=$SONAR_ADMIN_PASSWORD"
fi
if ! have SONAR_TOKEN; then
  t=$(curl -fsS -u "admin:$SONAR_ADMIN_PASSWORD" -X POST "$api/user_tokens/generate" -d name=github-actions -d type=GLOBAL_ANALYSIS_TOKEN |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
  [ -n "$t" ] && echo "SONAR_TOKEN=$t" >> .env
fi
echo "ready: https://redis.dashapp.cloud https://sonarqube.dashapp.cloud"
