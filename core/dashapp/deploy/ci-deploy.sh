#!/usr/bin/env bash
# The only command the GitHub Actions deploy key may run on the VPS. In /root/.ssh/authorized_keys:
#   restrict,command="/opt/dashapp/ci-deploy.sh" ssh-ed25519 AAAA... github-actions-dashapp-deploy
# The workflow runs `ssh root@<host> deploy <commit sha> < bundle.tgz`, where the bundle holds this folder's
# deployment files. Only the files listed below are installed: the secrets on the server (*.env, mongo/keyfile)
# are never replaced. Images are pinned to the commit; if the API is not healthy afterwards the previous tag
# is restored and the command fails.
set -euo pipefail
DIR=/opt/dashapp
FILES=(docker-compose.yml deploy.sh ci-deploy.sh mail-tls.sh nginx/bootstrap.conf nginx/dashapp.conf nginx/tls.conf mongo/init.js)

read -r verb sha extra <<<"${SSH_ORIGINAL_COMMAND:-}" || true
if [ "${verb:-}" != deploy ] || [[ ! "${sha:-}" =~ ^[0-9a-f]{40}$ ]] || [ -n "${extra:-}" ]; then
  echo "usage: deploy <40-character commit sha> < bundle.tgz" >&2
  exit 2
fi

exec 9>/var/lock/dashapp-deploy.lock
flock -w 900 9 || { echo "another deploy is still running" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
head -c 10000000 | tar -xzf - -C "$tmp" --no-same-owner --no-same-permissions
for f in "${FILES[@]}"; do
  [ -f "$tmp/$f" ] || { echo "bundle is missing $f" >&2; exit 1; }
done
# Write each file next to its target and rename it, so a running script (this one) is never changed in place.
for f in "${FILES[@]}"; do
  mode=0644; [[ "$f" == *.sh ]] && mode=0755
  install -D -m "$mode" "$tmp/$f" "$DIR/$f.new"
  mv -f "$DIR/$f.new" "$DIR/$f"
done
# Optional: who may sign up on the portal, written by the workflow from the PORTAL_ALLOWED_EMAILS secret.
if [ -f "$tmp/portal-allowed-emails" ]; then
  install -m 0600 "$tmp/portal-allowed-emails" "$DIR/portal-allowed-emails.new"
  mv -f "$DIR/portal-allowed-emails.new" "$DIR/portal-allowed-emails"
fi

previous=$(sed -n 's/^IMAGE_TAG=//p' "$DIR/.env" 2>/dev/null || true)
printf 'IMAGE_TAG=%s\n' "$sha" > "$DIR/.env.new" && mv -f "$DIR/.env.new" "$DIR/.env"
echo "deploying $sha (previous: ${previous:-latest})"

healthy() {
  for _ in $(seq 1 60); do  # first start also initialises the portal database and clones the repository
    curl -fsS -m 5 http://127.0.0.1:8080/health | grep -q '"status":"ok"' && curl -fsS -m 5 -o /dev/null http://127.0.0.1:8081/ &&
      curl -fsS -m 5 -o /dev/null http://127.0.0.1:4800/ && return 0
    sleep 2
  done
  return 1
}

cd "$DIR"
if bash deploy.sh && healthy; then
  docker image prune -f >/dev/null
  echo "deployed $sha"
  exit 0
fi

echo "deploy of $sha failed: restoring ${previous:-latest}" >&2
printf 'IMAGE_TAG=%s\n' "${previous:-latest}" > "$DIR/.env"
docker compose up -d api website portal >&2 || true
exit 1
