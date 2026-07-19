#!/usr/bin/env bash
set -euo pipefail

wait_for_url() {
  local name="$1"
  local url="$2"
  local attempts="${3:-60}"
  for ((attempt = 1; attempt <= attempts; attempt += 1)); do
    if curl --silent --show-error --fail "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  echo "Timed out waiting for $name at $url" >&2
  return 1
}

wait_for_url "Records Watch API" "http://127.0.0.1:3001/health/ready"
wait_for_url "Records Watch web" "http://127.0.0.1:3000/api/auth/login?returnTo=%2F"

unauthenticated_status="$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:3001/api/sources)"
if [[ "$unauthenticated_status" != "401" ]]; then
  echo "Expected unauthenticated API status 401, received $unauthenticated_status" >&2
  exit 1
fi

token_response="$(
  curl --silent --show-error --fail \
    --resolve identity.localhost:8080:127.0.0.1 \
    --request POST \
    --header 'content-type: application/x-www-form-urlencoded' \
    --data-urlencode 'grant_type=password' \
    --data-urlencode 'client_id=records-watch-smoke' \
    --data-urlencode 'username=analyst' \
    --data-urlencode 'password=records-watch-local' \
    http://identity.localhost:8080/realms/records-watch/protocol/openid-connect/token
)"

access_token="$(
  printf '%s' "$token_response" | node -e '
    const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (typeof input.access_token !== "string" || !input.access_token) process.exit(1);
    process.stdout.write(input.access_token);
  '
)"

session_response="$(
  curl --silent --show-error --fail \
    --header "authorization: Bearer $access_token" \
    http://127.0.0.1:3001/api/session
)"
printf '%s' "$session_response" | node -e '
  const session = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (session.subject !== "11111111-1111-4111-8111-111111111111") process.exit(1);
  if (session.role !== "analyst") process.exit(1);
  if (typeof session.tenantId !== "string" || !session.tenantId) process.exit(1);
'

sources_response="$(
  curl --silent --show-error --fail \
    --header "authorization: Bearer $access_token" \
    http://127.0.0.1:3001/api/sources
)"
printf '%s' "$sources_response" | node -e '
  const sources = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (!Array.isArray(sources) || sources.length !== 1) process.exit(1);
  if (sources[0].name !== "Humboldt Zoning Administrator Agenda Center") process.exit(1);
  if (sources[0].adapterVersion !== "1.0.0") process.exit(1);
'

web_status="$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:3000/)"
case "$web_status" in
  302|303|307|308) ;;
  *)
    echo "Expected unauthenticated web redirect, received $web_status" >&2
    exit 1
    ;;
esac

echo "Local stack smoke test passed"
