#!/usr/bin/env bash
# One-time VPS provisioning for dashapp.cloud (Ubuntu 24.04+).
# Installs Docker, Nginx, Certbot (snap) and a firewall that allows SSH, HTTP, HTTPS and SMTP only.
# Safe to run again: every step checks what is already there.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw nginx snapd git rsync

# Docker Engine and the Compose plugin. Docker's own repository first; Ubuntu's packages if it has no build for this release.
if ! command -v docker >/dev/null 2>&1; then
  . /etc/os-release
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  if apt-get update -y && apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; then
    echo "Installed Docker from download.docker.com"
  else
    rm -f /etc/apt/sources.list.d/docker.list
    apt-get update -y
    apt-get install -y docker.io docker-compose-v2 docker-buildx
    echo "Installed Docker from Ubuntu packages"
  fi
fi
systemctl enable --now docker

# Certbot from snap, as the Certbot site recommends (standards/SSL.md).
if ! command -v certbot >/dev/null 2>&1; then
  snap install core
  snap install --classic certbot
  ln -sf /snap/bin/certbot /usr/bin/certbot
fi
mkdir -p /var/www/certbot /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh <<'HOOK'
#!/bin/sh
systemctl reload nginx
HOOK
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

# Firewall: SSH first so the session is never cut off.
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 25/tcp
ufw --force enable

systemctl enable --now nginx
docker --version
docker compose version
certbot --version
