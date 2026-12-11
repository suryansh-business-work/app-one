#!/usr/bin/env bash
# Regression suite for the deployment files: one check per defect found, plus config invariants.
# Static checks run anywhere; the Nginx syntax check needs Docker.
#   bash deploy/tests/regression.sh
set -uo pipefail
cd "$(dirname "$0")/.."
pass=0; fail=0
ok()  { echo "PASS  $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  $1"; fail=$((fail + 1)); }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi; }

# 2026-12-11: Ubuntu's nginx.conf already sets these at http level; repeating them in a site file fails `nginx -t`.
for d in server_tokens ssl_protocols ssl_prefer_server_ciphers ssl_session_cache; do
  check "nginx site file does not set $d at http level" bash -c "! grep -E '^$d' nginx/dashapp.conf"
done
check "TLS settings live in the snippet" grep -q '^ssl_protocols TLSv1.2 TLSv1.3;' nginx/tls.conf
check "every HTTPS server includes the TLS snippet" test "$(grep -c 'listen 443 ssl;' nginx/dashapp.conf)" = "$(grep -c 'include snippets/dashapp-tls.conf;' nginx/dashapp.conf)"

# 2026-12-11: `nginx -t && reload` hid a failed config test under `set -e`.
check "deploy.sh never chains nginx -t with &&" bash -c "! grep -E 'nginx -t *&&' deploy.sh"
check "deploy.sh runs with set -euo pipefail" grep -q '^set -euo pipefail' deploy.sh

# 2026-12-11: boky/postfix keeps rspamd DKIM keys in /var/lib/rspamd/dkim; a wrong mount regenerates the key on restart.
check "DKIM keys persisted at the rspamd path" grep -q 'dkim-keys:/var/lib/rspamd/dkim' docker-compose.yml

# 2026-12-11: Mailflare makes the first registrant admin; first-run setup must never be public.
check "mail host blocks /setup and register" grep -q 'location ~ \^/(setup|api/auth/register)(/|\$)' nginx/dashapp.conf

# Only Nginx and SMTP face the internet.
check "MongoDB publishes no port" bash -c "! awk '/^  mongo:/,/^  api:/' docker-compose.yml | grep -q 'ports:'"
check "Postfix publishes no port" bash -c "! awk '/^  postfix:/,/^  mailflare:/' docker-compose.yml | grep -q 'ports:'"
check "HTTP ports bind to 127.0.0.1 only" bash -c "! grep -E '^\s+- \"[0-9]+:[0-9]+\"' docker-compose.yml | grep -v '\"25:25\"'"
check "MongoDB runs with a keyfile (auth on)" grep -q -- '--keyFile' docker-compose.yml

# The test stack must send the same CSP as production, or e2e tests miss CSP breakage.
prod_csp=$(grep -o 'Content-Security-Policy "[^"]*"' nginx/dashapp.conf)
test_csp=$(grep -o 'Content-Security-Policy "[^"]*"' test-stack/proxy.conf)
check "test proxy CSP equals production CSP" test -n "$prod_csp" -a "$prod_csp" = "$test_csp"

# MCP through Nginx: long-lived streams need buffering off and the public Host.
check "MCP location disables proxy buffering" bash -c "awk '/location \/mcp/,/}/' nginx/dashapp.conf | grep -q 'proxy_buffering off'"
check "MCP location forwards Host" bash -c "awk '/location \/mcp/,/}/' nginx/dashapp.conf | grep -q 'proxy_set_header Host \$host'"
check "HSTS on every HTTPS server" test "$(grep -c 'listen 443 ssl;' nginx/dashapp.conf)" = "$(grep -c 'Strict-Transport-Security' nginx/dashapp.conf)"

# Secrets are generated on the server, never committed.
check "no secret values in deploy files" bash -c "! grep -rEn '(PASSWORD|TOKEN|SECRET|KEY)=[A-Za-z0-9]{12,}' --include='*.yml' --include='*.sh' --include='*.conf' ."

# Deploys run only through GitHub Actions and the forced-command script.
wf=../../../.github/workflows/dashapp-deploy.yml
ci_files=$(sed -n 's/^FILES=(\(.*\))$/\1/p' ci-deploy.sh | tr ' ' '\n' | sort | tr '\n' ' ')
wf_files=$(grep -o 'tar -czf "$RUNNER_TEMP/deploy.tgz" .*' "$wf" 2>/dev/null | cut -d' ' -f4- | tr ' ' '\n' | sort | tr '\n' ' ')
check "workflow bundles exactly the files ci-deploy.sh installs" test -n "$ci_files" -a "$ci_files" = "$wf_files"
check "every bundled file exists" bash -c "for f in $ci_files; do [ -f \"\$f\" ] || exit 1; done"
check "ci-deploy.sh accepts only 'deploy <40-hex sha>'" grep -q '\^\[0-9a-f\]{40}\$' ci-deploy.sh
check "ci-deploy.sh never installs secrets" bash -c "! sed -n 's/^FILES=(\(.*\))\$/\1/p' ci-deploy.sh | grep -Eq '\.env|keyfile'"
check "compose pins app images to IMAGE_TAG" test "$(grep -c 'dashapp-\(api\|website\):\${IMAGE_TAG:-latest}' docker-compose.yml)" = 2
check "deploy job runs only on main pushes" grep -q "if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'" "$wf"

# Full Nginx syntax check with dummy certificates (needs Docker).
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  tmp=$(mktemp -d)
  for h in dashapp.cloud mail.dashapp.cloud; do
    mkdir -p "$tmp/le/live/$h"
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj "/CN=$h" \
      -keyout "$tmp/le/live/$h/privkey.pem" -out "$tmp/le/live/$h/fullchain.pem" >/dev/null 2>&1
  done
  check "nginx -t accepts the production config" docker run --rm \
    -v "$PWD/nginx/dashapp.conf:/etc/nginx/conf.d/default.conf:ro" \
    -v "$PWD/nginx/tls.conf:/etc/nginx/snippets/dashapp-tls.conf:ro" \
    -v "$tmp/le:/etc/letsencrypt:ro" nginx:alpine nginx -t
  rm -rf "$tmp"
else
  echo "SKIP  nginx -t (Docker not available)"
fi

echo "== $pass passed, $fail failed"
[ "$fail" -eq 0 ]
