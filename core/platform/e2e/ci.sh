#!/usr/bin/env bash
# The portals' end-to-end and accessibility tests in one command, on a clean ubuntu-24.04 with Node 24 and Docker:
#   PORTAL_IMAGES='suryanshbusiness/dashapp-portal-{id}:<commit>' bash core/platform/e2e/ci.sh 1/4
# The portals under test come from, in this order:
#   PORTAL_IMAGES            their images, `{id}` standing for the portal: the files production will run
#   core/platform/out/<id>/  the files the images job puts into those images ("portal" and "web")
#   PORTAL_BIN, PORTAL_WEB   anywhere else (README.md)
# MongoDB is started in Docker unless TEST_MONGODB_URI names one; RabbitMQ is used when TEST_AMQP_URL names one.
# Ends with an error when a test fails or a page has a finding. REPORT_DIR gets the totals for the pull request.
set -euo pipefail
cd "$(dirname "$0")"
SHARD=${1:-1/1}
OUT=$PWD/../out
WORK=$(mktemp -d)
MONGO=

finish() {
  [ -z "$MONGO" ] || docker rm -f mongo >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap finish EXIT

portals() {
  if [ -n "${E2E_PORTALS:-}" ]; then tr -s ', ' '\n' <<<"$E2E_PORTALS" | sed '/^$/d'
  else node -p 'require("../catalog/apps.json").apps.map((app) => app.id).join("\n")'; fi
}

# The server and the web app out of one portal image, without starting it.
unpack() {
  local id=$1 image=${PORTAL_IMAGES//'{id}'/$1} box
  # The registry answers with a 502 now and then: that says nothing about the portals.
  for wait in 5 15 45 0; do
    docker pull --quiet "$image" >/dev/null && break
    [ "$wait" != 0 ] || return 1
    sleep "$wait"
  done
  box=$(docker create "$image")
  mkdir -p "$WORK/$id"
  docker cp --quiet "$box:/app/portal" "$WORK/$id/portal"
  docker cp --quiet "$box:/app/web" "$WORK/$id/web"
  docker rm "$box" >/dev/null
}

if [ -n "${PORTAL_IMAGES:-}" ]; then
  export WORK PORTAL_IMAGES
  export -f unpack
  portals | xargs -P 6 -I '{}' bash -euo pipefail -c 'unpack "$1"' _ '{}'
  export PORTAL_BIN="$WORK/{id}/portal" PORTAL_WEB="$WORK/{id}/web"
elif [ -z "${PORTAL_BIN:-}" ] && [ -d "$OUT" ]; then
  # Only what this build made; and a download of an artifact loses the right to run.
  E2E_PORTALS=${E2E_PORTALS:-$(cd "$OUT" && ls -m)}
  export E2E_PORTALS PORTAL_BIN="$OUT/{id}/portal" PORTAL_WEB="$OUT/{id}/web"
  chmod +x "$OUT"/*/portal
fi

if [ -z "${TEST_MONGODB_URI:-}" ]; then
  bash ../../ci/mongo.sh
  MONGO=started # only now: a container of that name that was here before stays
fi

npm ci --no-audit --no-fund
[ -n "${E2E_CHANNEL:-}" ] || npx playwright install --with-deps --only-shell chromium
echo "Portals under test: $(portals | paste -sd ' ')"
npx playwright test --shard="$SHARD"
