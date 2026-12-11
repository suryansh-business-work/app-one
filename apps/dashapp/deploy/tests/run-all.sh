#!/usr/bin/env bash
# Runs every test suite in Docker on a machine with Docker (the VPS or CI): nothing is installed on the host.
#   bash deploy/tests/run-all.sh                 all suites
#   bash deploy/tests/run-all.sh server website  only some: server | website | regression | e2e | stress
# Logs go to test-results/<suite>.log. Production is never touched; run sanity.sh separately for that.
set -uo pipefail
APP="$(cd "$(dirname "$0")/../.." && pwd)"          # apps/dashapp
OUT="${OUT:-$APP/test-results}"; mkdir -p "$OUT"
if [ $# -gt 0 ]; then SUITES=("$@"); else SUITES=(server website regression e2e stress); fi
TEST_MCP_TOKEN="test-stack-token-0123456789abcdef0123456789"
PLAYWRIGHT_VERSION="$(sed -n 's/.*"@playwright\/test": *"\([0-9.]*\)".*/\1/p' "$APP/website/package.json")"
declare -A RESULT

run() { # run <suite> <command...>: logs output, records pass/fail
  local name="$1"; shift
  echo "==> $name"
  if "$@" >"$OUT/$name.log" 2>&1; then RESULT[$name]=PASS; else RESULT[$name]=FAIL; fi
  tail -n 25 "$OUT/$name.log"
  echo "<== $name: ${RESULT[$name]}"
}

server_tests() {
  # Host networking: downloads from the Rust CDNs stall on some VPS bridge networks.
  docker rm -f dashapp-ci-mongo >/dev/null 2>&1 || true
  docker run -d --name dashapp-ci-mongo -p 127.0.0.1:27017:27017 --tmpfs /data/db mongo:8 --replSet rs0 --bind_ip_all >/dev/null
  for _ in $(seq 1 30); do
    docker exec dashapp-ci-mongo mongosh --quiet --eval "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] }).ok }" 2>/dev/null | grep -q 1 && break
    sleep 2
  done
  sleep 3
  docker run --rm --network host -e CARGO_HTTP_TIMEOUT=60 -e CARGO_NET_RETRY=10 -v "$APP:/work" -v cargo-reg:/usr/local/cargo/registry \
    -v dashapp-cov-target:/work/server/target -w /work/server \
    -e "TEST_MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true" rust:1-bookworm bash -ec '
      rustup component add llvm-tools-preview rustfmt clippy >/dev/null 2>&1
      curl -sSfL https://github.com/taiki-e/cargo-llvm-cov/releases/latest/download/cargo-llvm-cov-x86_64-unknown-linux-gnu.tar.gz | tar xz -C /usr/local/cargo/bin
      cargo fmt --check
      cargo clippy --all-targets --locked -- -D warnings
      cargo llvm-cov --locked --ignore-filename-regex '/src/derived/' --fail-under-lines 100 --fail-under-functions 100 --summary-only'
  local rc=$?
  docker rm -f dashapp-ci-mongo >/dev/null 2>&1
  return $rc
}

website_tests() {
  docker run --rm -v "$APP/website:/src:ro" node:24-bookworm bash -ec '
    cp -r /src /w && cd /w && rm -rf node_modules dist
    npm ci --no-audit --no-fund
    npm run build
    npm test'
}

stack_up() {
  docker compose -p dashapp-test -f "$APP/deploy/test-stack/docker-compose.yml" up -d --wait --force-recreate >/dev/null 2>&1
  for _ in $(seq 1 30); do curl -sf http://127.0.0.1:18080/health >/dev/null && return 0; sleep 2; done
  return 1
}
stack_down() { docker compose -p dashapp-test -f "$APP/deploy/test-stack/docker-compose.yml" down -v >/dev/null 2>&1; }

e2e_tests() {
  stack_up || return 1
  docker run --rm --network host --ipc=host -v "$APP/website:/src:ro" -e BASE_URL=http://127.0.0.1:18080 -e "MCP_TOKEN=$TEST_MCP_TOKEN" \
    "mcr.microsoft.com/playwright:v$PLAYWRIGHT_VERSION-noble" bash -ec '
      cp -r /src /w && cd /w && rm -rf node_modules dist
      npm ci --no-audit --no-fund
      npx playwright test'
}

stress_tests() {
  stack_up || return 1   # fresh API process: empty rate limiter
  local rc=0
  for s in website api mcp; do
    echo "--- k6 $s"
    docker run --rm --network host -v "$APP/deploy/tests/stress:/s:ro" grafana/k6 run --quiet \
      -e BASE_URL=http://127.0.0.1:18080 -e API_URL=http://127.0.0.1:18081 -e "MCP_TOKEN=$TEST_MCP_TOKEN" "/s/$s.js" || rc=1
  done
  echo "--- API memory after load"; docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' | grep dashapp-test
  return $rc
}

for s in "${SUITES[@]}"; do
  case "$s" in
    server) run server server_tests ;;
    website) run website website_tests ;;
    regression) run regression bash "$APP/deploy/tests/regression.sh" ;;
    e2e) run e2e e2e_tests ;;
    stress) run stress stress_tests ;;
    *) echo "unknown suite: $s"; exit 2 ;;
  esac
done
stack_down

echo; echo "== Summary"; failed=0
for s in "${SUITES[@]}"; do echo "${RESULT[$s]}  $s"; [ "${RESULT[$s]}" = PASS ] || failed=1; done
exit $failed
