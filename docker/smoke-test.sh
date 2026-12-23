#!/bin/bash
# End-to-end check of a built image: signs up, creates a vault, writes and reads a note through the web port.
# Usage: docker/smoke-test.sh http://localhost:3000
set -euo pipefail

base="${1:-http://localhost:3000}"
jar="$(mktemp)"
email="smoke-$RANDOM@example.test"
password="Smoke-test-1!"

for i in $(seq 1 90); do
	if curl -fsS "$base/api/health" >/dev/null 2>&1; then break; fi
	if [ "$i" = 90 ]; then echo "app did not become healthy"; exit 1; fi
	sleep 2
done
echo "health: $(curl -fsS "$base/api/health")"

curl -fsS "$base/login" >/dev/null
curl -fsS -X POST "$base/api/auth/register" -H 'Content-Type: application/json' \
	-d "{\"email\":\"$email\",\"password\":\"$password\"}" >/dev/null
curl -fsS -c "$jar" -X POST "$base/api/auth/login?useCookies=true" -H 'Content-Type: application/json' \
	-d "{\"email\":\"$email\",\"password\":\"$password\"}" >/dev/null

vault=$(curl -fsS -b "$jar" -X POST "$base/api/vaults" -H 'Content-Type: application/json' -d '{"name":"Smoke"}' |
	sed -E 's/.*"id":"([^"]+)".*/\1/')
curl -fsS -b "$jar" -X PUT "$base/api/vaults/$vault/files" -H 'Content-Type: application/json' \
	-d '{"path":"Folder/Hello.md","content":"# Hello [[World]]"}' >/dev/null
content=$(curl -fsS -b "$jar" "$base/api/vaults/$vault/files?path=folder%2Fhello.md")

case "$content" in
*'# Hello [[World]]'*) echo "smoke test passed" ;;
*) echo "unexpected content: $content"; exit 1 ;;
esac
