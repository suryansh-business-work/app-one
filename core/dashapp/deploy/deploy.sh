#!/usr/bin/env bash
# Deploys the dashapp.cloud stack on the VPS. Run as root from /opt/dashapp after provision.sh.
#   bash deploy.sh            pull images, start containers, issue certificates if missing, reload Nginx
# Secrets are generated once into *.env files (mode 600) and kept on the server only.
set -euo pipefail
cd "$(dirname "$0")"

CERT_EMAIL="${CERT_EMAIL:-ops@dashapp.cloud}"
rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "${1:-40}"; }

# ---- Secrets (first run only) ----
umask 077
if [ ! -f mongo/keyfile ]; then
  openssl rand -base64 756 > mongo/keyfile
  chown 999:999 mongo/keyfile
  chmod 400 mongo/keyfile
fi
if [ ! -f mongo.env ]; then
  cat > mongo.env <<EOF
MONGO_INITDB_ROOT_USERNAME=root
MONGO_INITDB_ROOT_PASSWORD=$(rand 40)
MONGO_APP_DB=dashapp
MONGO_APP_USER=dashapp
MONGO_APP_PASSWORD=$(rand 40)
EOF
fi
# shellcheck disable=SC1091
. ./mongo.env
if [ ! -f api.env ]; then
  cat > api.env <<EOF
APP_ENV=production
BIND_ADDR=0.0.0.0:8080
MONGODB_URI=mongodb://${MONGO_APP_USER}:${MONGO_APP_PASSWORD}@mongo:27017/${MONGO_APP_DB}?replicaSet=rs0&authSource=${MONGO_APP_DB}
MONGODB_DB_NAME=${MONGO_APP_DB}
MCP_TOKEN=$(rand 48)
PUBLIC_HOST=dashapp.cloud
RUST_LOG=info
EOF
fi
if [ ! -f mailflare.env ]; then
  cat > mailflare.env <<EOF
APP_URL=https://mail.dashapp.cloud
TRUST_PROXY=1
SMTP_INBOUND_PORT=25
MAIL_HOSTNAME=mail.dashapp.cloud
SMTP_URL=smtp://postfix:587
MCP_ENCRYPTION_KEY=$(rand 48)
EOF
fi
if [ ! -f mongo/portal-keyfile ]; then
  openssl rand -base64 756 > mongo/portal-keyfile
  chown 999:999 mongo/portal-keyfile
  chmod 400 mongo/portal-keyfile
fi
if [ ! -f portal-mongo.env ]; then
  cat > portal-mongo.env <<EOF
MONGO_INITDB_ROOT_USERNAME=root
MONGO_INITDB_ROOT_PASSWORD=$(rand 40)
EOF
fi
# shellcheck disable=SC1091
. ./portal-mongo.env
if [ ! -f portal.env ]; then
  cat > portal.env <<EOF
PORTAL_PUBLIC_ORIGIN=https://app.dashapp.cloud
PORTAL_TRUST_PROXY=1
PORTAL_MONGODB_URI=mongodb://${MONGO_INITDB_ROOT_USERNAME}:${MONGO_INITDB_ROOT_PASSWORD}@portal-mongo:27017/standards-portal?replicaSet=rs0&authSource=admin
PORTAL_REPO_URL=https://github.com/suryansh-business-work/app-one.git
PORTAL_ALLOWED_EMAILS=
EOF
fi
# Who may sign up on the portal comes from the PORTAL_ALLOWED_EMAILS GitHub secret, installed by ci-deploy.sh.
if [ -f portal-allowed-emails ]; then
  allowed=$(tr -d '\r\n ' < portal-allowed-emails)
  sed -i "s|^PORTAL_ALLOWED_EMAILS=.*|PORTAL_ALLOWED_EMAILS=${allowed}|" portal.env
fi
umask 022

# ---- Certificates (HTTP-01 via webroot; Nginx keeps serving the challenge path) ----
mkdir -p /var/www/certbot
if [ ! -f /etc/letsencrypt/live/dashapp.cloud/fullchain.pem ] || [ ! -f /etc/letsencrypt/live/mail.dashapp.cloud/fullchain.pem ]; then
  rm -f /etc/nginx/sites-enabled/default
  cp nginx/bootstrap.conf /etc/nginx/sites-available/dashapp.conf
  ln -sf /etc/nginx/sites-available/dashapp.conf /etc/nginx/sites-enabled/dashapp.conf
  nginx -t
  systemctl reload nginx
  certbot certonly --webroot -w /var/www/certbot --key-type ecdsa --non-interactive --agree-tos -m "$CERT_EMAIL" \
    --cert-name dashapp.cloud -d dashapp.cloud -d www.dashapp.cloud ${CERTBOT_EXTRA:-}
  certbot certonly --webroot -w /var/www/certbot --key-type ecdsa --non-interactive --agree-tos -m "$CERT_EMAIL" \
    --cert-name mail.dashapp.cloud -d mail.dashapp.cloud ${CERTBOT_EXTRA:-}
fi
# Hosts added later get their certificate from the live config: its first port-80 server is the default for
# every name and serves the challenge path, so the sites keep running.
if [ ! -f /etc/letsencrypt/live/app.dashapp.cloud/fullchain.pem ]; then
  certbot certonly --webroot -w /var/www/certbot --key-type ecdsa --non-interactive --agree-tos -m "$CERT_EMAIL" \
    --cert-name app.dashapp.cloud -d app.dashapp.cloud ${CERTBOT_EXTRA:-}
fi
rm -f /etc/nginx/sites-enabled/default
cp nginx/tls.conf /etc/nginx/snippets/dashapp-tls.conf
cp nginx/dashapp.conf /etc/nginx/sites-available/dashapp.conf
ln -sf /etc/nginx/sites-available/dashapp.conf /etc/nginx/sites-enabled/dashapp.conf
nginx -t
systemctl reload nginx

# ---- STARTTLS on port 25: Mailflare's copy of the mail certificate, refreshed by certbot after each renewal ----
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
install -m 0755 mail-tls.sh /etc/letsencrypt/renewal-hooks/deploy/dashapp-mail-tls.sh
bash mail-tls.sh

# ---- Containers ----
# SERVICES limits the run to some services, e.g. SERVICES="mongo website" bash deploy.sh
docker compose pull ${SERVICES:-}
docker compose up -d ${SERVICES:+--no-deps} ${SERVICES:-}
docker compose ps
