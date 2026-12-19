#!/usr/bin/env bash
# Days left on the certificate of every public host. Exit 3 when one has 5 days or fewer or does not answer, 4 when
# the server cannot be reached from here at all: renewing would not help then.
#   bash core/ci/certificates.sh
# certbot.timer on the server renews every certificate 30 days before it ends; this makes sure somebody notices when it did not.
set -uo pipefail
LIMIT=5
catalog="$(dirname "$0")/../platform/catalog/apps.json"
hosts="dashapp.cloud www.dashapp.cloud mail.dashapp.cloud app.dashapp.cloud redis.dashapp.cloud sonarqube.dashapp.cloud $(jq -r '.apps[].id + ".dashapp.cloud"' "$catalog")"
reached() { timeout 8 bash -c '</dev/tcp/dashapp.cloud/443' 2>/dev/null; }
for wait in 10 20 30 30 0; do reached && break; sleep "$wait"; done
reached || { echo "::error::This machine cannot reach dashapp.cloud on port 443. Nothing was checked."; exit 4; }
short=0
for host in $hosts; do
  if ! getent ahostsv4 "$host" >/dev/null; then echo "::warning::$host has no DNS record"; continue; fi
  cert=$(echo | timeout 20 openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null | openssl x509 2>/dev/null)
  if [ -z "$cert" ]; then echo "::error::$host does not answer on port 443"; short=1; continue; fi
  if ! openssl x509 -noout -checkhost "$host" <<<"$cert" | grep -q "does match"; then echo "::warning::$host is not in a certificate yet: the next deployment asks for it"; continue; fi
  days=$(( ($(date -d "$(openssl x509 -noout -enddate <<<"$cert" | cut -d= -f2)" +%s) - $(date +%s)) / 86400 ))
  echo "$host: $days days left"
  [ "$days" -gt "$LIMIT" ] || { echo "::error::The certificate of $host ends in $days days"; short=1; }
done
[ "$short" -eq 0 ] || exit 3
