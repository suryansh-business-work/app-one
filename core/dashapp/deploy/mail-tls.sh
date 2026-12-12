#!/usr/bin/env bash
# Gives Mailflare a copy of mail.dashapp.cloud's Let's Encrypt certificate, so its SMTP server on port 25 offers
# STARTTLS. Mailflare runs as `node` (uid 1000) and cannot read Let's Encrypt's root-only key, so the files are
# copied into /opt/dashapp/mail-tls (owned by 1000, mode 600) and mounted read-only at /tls.
# deploy.sh runs this on every deploy and installs it as a certbot deploy hook, which runs it after each renewal.
# Mailflare reads the certificate only when it starts, so a changed certificate restarts a running Mailflare.
set -euo pipefail
LIVE=/etc/letsencrypt/live/mail.dashapp.cloud
DIR=/opt/dashapp
DEST="$DIR/mail-tls"

# As a certbot hook, act only for this certificate.
[ "${RENEWED_LINEAGE:-$LIVE}" = "$LIVE" ] || exit 0

install -d -m 0700 -o 1000 -g 1000 "$DEST"
changed=0
for f in fullchain.pem privkey.pem; do
  if ! cmp -s "$LIVE/$f" "$DEST/$f"; then
    install -m 0600 -o 1000 -g 1000 "$LIVE/$f" "$DEST/$f.new"
    mv -f "$DEST/$f.new" "$DEST/$f"
    changed=1
  fi
done

cd "$DIR"
if [ "$changed" = 1 ] && [ -n "$(docker compose ps -q mailflare 2>/dev/null)" ]; then
  docker compose restart mailflare
fi
