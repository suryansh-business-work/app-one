#!/usr/bin/env bash
# Sanity (smoke) suite for production: read-only checks to run after every deploy.
#   bash deploy/tests/sanity.sh                       public checks
#   DASHAPP_MCP_TOKEN=... bash deploy/tests/sanity.sh  also checks the MCP tools with the real token
#   SKIP_SMTP=1 bash deploy/tests/sanity.sh            skips the port 25 banner (networks that block port 25)
# Exits non-zero if any check fails. Writes nothing (the contact form is only checked with invalid input).
set -uo pipefail
SITE="${SITE:-https://dashapp.cloud}"
MAIL="${MAIL:-https://mail.dashapp.cloud}"
PORTAL="${PORTAL:-https://app.dashapp.cloud}"
IP="${SERVER_IP:-148.135.136.107}"
pass=0; fail=0
ok()  { echo "PASS  $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  $1"; fail=$((fail + 1)); }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi; }
code() { curl -s -o /dev/null -m 15 -w '%{http_code}' "$@"; }
redirect() { curl -s -o /dev/null -m 15 -w '%{http_code} %{redirect_url}' "$1"; }
cert_days() {
  local end; end=$(echo | openssl s_client -connect "$1:443" -servername "$1" 2>/dev/null | openssl x509 -noout -enddate | cut -d= -f2)
  echo $(( ( $(date -d "$end" +%s) - $(date +%s) ) / 86400 ))
}

echo "== Website and API ($SITE)"
check "home 200"                     test "$(code "$SITE/")" = 200
check "home mentions DashApp"         bash -c "curl -s -m 15 '$SITE/' | grep -q 'DashApp'"
check "privacy 200"                   test "$(code "$SITE/privacy")" = 200
check "unknown page 404"              test "$(code "$SITE/sanity-missing-page")" = 404
check "sitemap 200"                   test "$(code "$SITE/sitemap-index.xml")" = 200
check "http -> https 301"             test "$(redirect "http://dashapp.cloud/")" = "301 https://dashapp.cloud/"
check "www -> apex 301"               test "$(redirect "https://www.dashapp.cloud/")" = "301 https://dashapp.cloud/"
headers=$(curl -sI -m 15 "$SITE/")
check "HSTS header"                   grep -qi '^strict-transport-security: max-age=31536000; includeSubDomains' <<<"$headers"
check "CSP header"                    grep -qi "^content-security-policy: default-src 'self'; script-src 'self'" <<<"$headers"
check "nosniff header"                grep -qi '^x-content-type-options: nosniff' <<<"$headers"
check "health ok with database"       bash -c "curl -s -m 15 '$SITE/health' | grep -q '\"status\":\"ok\",\"database\":true'"
check "GraphQL getHealth"             bash -c "curl -s -m 15 '$SITE/api/graphql' -H 'content-type: application/json' -d '{\"query\":\"{ getHealth { status database } }\"}' | grep -q '\"database\":true'"
check "GraphQL validation (no write)" bash -c "curl -s -m 15 '$SITE/api/graphql' -H 'content-type: application/json' -d '{\"query\":\"mutation(\$i: SubmitContactInput!){ submitContact(input:\$i){ __typename } }\",\"variables\":{\"i\":{\"name\":\"A\",\"email\":\"x\",\"message\":\"y\"}}}' | grep -q 'ValidationError'"
check "GraphQL introspection off"     bash -c "curl -s -m 15 '$SITE/api/graphql' -H 'content-type: application/json' -d '{\"query\":\"{ __schema { queryType { name } } }\"}' | grep -q '\"__schema\":null'"
check "MCP without token 401"         test "$(code -X POST "$SITE/mcp" -H 'content-type: application/json' -d '{}')" = 401
check "MCP wrong token 401"           test "$(code -X POST "$SITE/mcp" -H 'authorization: Bearer wrong' -H 'content-type: application/json' -d '{}')" = 401
if [ -n "${DASHAPP_MCP_TOKEN:-}" ]; then
  hdr=$(mktemp)
  init='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"sanity","version":"1"}}}'
  H=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H "authorization: Bearer $DASHAPP_MCP_TOKEN")
  check "MCP initialize"              bash -c "curl -s -m 15 -D '$hdr' '$SITE/mcp' ${H[*]@Q} -d '$init' | grep -q '\"name\":\"dashapp\"'"
  sid=$(grep -i '^mcp-session-id' "$hdr" | cut -d' ' -f2 | tr -d '\r'); rm -f "$hdr"
  curl -s -m 15 -o /dev/null "$SITE/mcp" "${H[@]}" -H "mcp-session-id: $sid" -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  tools=$(curl -s -m 15 "$SITE/mcp" "${H[@]}" -H "mcp-session-id: $sid" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}')
  for t in get_health list_leads get_lead update_lead_status lead_stats; do check "MCP tool $t listed" grep -q "\"$t\"" <<<"$tools"; done
  check "MCP get_health ok"           bash -c "curl -s -m 15 '$SITE/mcp' ${H[*]@Q} -H 'mcp-session-id: $sid' -d '{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"get_health\",\"arguments\":{}}}' | grep -q 'database'"
else
  echo "SKIP  MCP tool checks (set DASHAPP_MCP_TOKEN)"
fi

echo "== Mail ($MAIL)"
# /login is the sign-in page (200), or redirects to /setup until the primary admin exists.
check "mail login reachable"          bash -c "case \"\$(curl -s -o /dev/null -m 15 -w '%{http_code} %{redirect_url}' '$MAIL/login')\" in 200\ *|30[278]\ */setup) exit 0;; *) exit 1;; esac"
# /setup is Mailflare's first-run wizard (a page, or a redirect to /login once the admin exists).
check "mail /setup reachable"         bash -c "case \"\$(curl -s -o /dev/null -m 15 -w '%{http_code}' '$MAIL/setup')\" in 200|302|303|307|308) exit 0;; *) exit 1;; esac"
# Register refuses an empty request: 400 before setup, 403 once the primary admin exists. Never 2xx or 5xx.
check "mail register refuses empty"   bash -c "case \"\$(curl -s -o /dev/null -m 15 -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' '$MAIL/api/auth/register')\" in 400|403) exit 0;; *) exit 1;; esac"
check "mail http -> https"            test "$(redirect "http://mail.dashapp.cloud/")" = "301 https://mail.dashapp.cloud/"
# GitHub-hosted runners block outbound port 25, so the deploy workflow sets SKIP_SMTP=1.
if [ -n "${SKIP_SMTP:-}" ]; then
  echo "SKIP  SMTP banner on port 25 (SKIP_SMTP set)"
else
  check "SMTP 220 banner on port 25"  bash -c "exec 3<>/dev/tcp/$IP/25; timeout 10 head -c 3 <&3 | grep -q 220"
  check "SMTP STARTTLS with a valid mail.dashapp.cloud certificate" bash -c "echo QUIT | timeout 20 openssl s_client -starttls smtp -connect $IP:25 -servername mail.dashapp.cloud -verify_hostname mail.dashapp.cloud 2>/dev/null | grep -q 'Verify return code: 0'"
fi

echo "== Standards Portal ($PORTAL)"
check "portal page 200"               test "$(code "$PORTAL/")" = 200
check "portal is the Standards Portal" bash -c "curl -s -m 15 '$PORTAL/' | grep -qi '<div id=\"root\"'"
check "portal http -> https"          test "$(redirect "http://app.dashapp.cloud/")" = "301 https://app.dashapp.cloud/"
check "portal API needs a session"    test "$(code "$PORTAL/api/settings")" = 401
# Sign-up is limited to the allowlist: an unknown email is refused, nothing is created.
check "portal refuses unknown sign-up" test "$(code -X POST -H 'content-type: application/json' -H 'x-portal-request: 1' -H "origin: $PORTAL" \
  -d '{"name":"Sanity","email":"sanity-check@example.invalid","password":"not-a-real-password-123"}' "$PORTAL/api/auth/signup")" = 403
check "portal blocks cross-site writes" test "$(code -X POST -H 'content-type: application/json' -H 'x-portal-request: 1' -H 'origin: https://evil.example' \
  -d '{}' "$PORTAL/api/auth/signin")" = 403

echo "== Organization portals (<id>.dashapp.cloud, every app in core/platform/catalog/apps.json)"
CATALOG="${CATALOG:-$(dirname "$0")/../../../platform/catalog/apps.json}"
PORTAL_HOSTS=""
PORTAL_IDS=$(jq -r '.apps[].id' "$CATALOG" 2>/dev/null || node -e 'for (const a of require(process.argv[1]).apps) console.log(a.id)' "$(cd "$(dirname "$CATALOG")" && pwd)/apps.json")
for id in $PORTAL_IDS; do
  host="$id.dashapp.cloud"
  if ! getent ahostsv4 "$host" >/dev/null; then echo "SKIP  $host has no DNS record yet"; continue; fi
  PORTAL_HOSTS="$PORTAL_HOSTS $host"
  check "$host page 200"                     test "$(code "https://$host/")" = 200
  check "$host health ok, database and events ok" bash -c "curl -s -m 15 'https://$host/health' | grep -q '\"status\":\"ok\",\"database\":\"ok\",\"events\":\"ok\"'"
  check "$host API needs a session"          test "$(code "https://$host/api/session")" = 401
done

echo "== TLS"
for h in dashapp.cloud mail.dashapp.cloud app.dashapp.cloud $PORTAL_HOSTS; do
  days=$(cert_days "$h")
  check "$h certificate valid > 14 days ($days)" test "$days" -gt 14
  check "$h refuses TLS 1.1"          bash -c "! echo | openssl s_client -connect $h:443 -servername $h -tls1_1 2>/dev/null | grep -q 'BEGIN CERTIFICATE'"
done

echo "== $pass passed, $fail failed"
[ "$fail" -eq 0 ]
