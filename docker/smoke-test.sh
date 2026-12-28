#!/bin/bash
# End-to-end check of a built image: runs first-run setup with the token from the container log, signs up a
# second user, creates a vault, writes and reads a note through the web port.
# Usage: docker/smoke-test.sh http://localhost:3000 <container-name>
set -euo pipefail
# Name the failing step, so CI can show it in the run summary.
trap 'echo "::error title=smoke test ($container)::failed at line $LINENO: $BASH_COMMAND"' ERR

base="${1:-http://localhost:3000}"
container="${2:?container name required}"
jar="$(mktemp)"
email="smoke-$RANDOM@example.test"
password="Smoke-test-1!"

for i in $(seq 1 90); do
	if curl -fsS "$base/api/health" >/dev/null 2>&1; then break; fi
	if [ "$i" = 90 ]; then echo "app did not become healthy"; exit 1; fi
	sleep 2
done
echo "health: $(curl -fsS "$base/api/health")"

# First run: the setup token is the first non-empty line after the banner in the log.
# awk reads to the end: exiting early would cut off docker logs, and pipefail would count that as a failure.
token=$(docker logs "$container" 2>&1 | awk '/enter this setup token/ { found = 1; next } found && NF && !done { print $1; done = 1 }')
if [ -z "$token" ]; then echo "no setup token in the log"; exit 1; fi
docker exec "$container" /entrypoint.sh health
curl -fsS "$base/setup" >/dev/null
# The pages and files of the web app. The page of a shared note is there for any token.
for path in / /register /s/any-token /manifest.webmanifest /pdfjs/pdf.worker.min.mjs; do curl -fsS "$base$path" >/dev/null; done
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/nothing")" = 404
echo "web app is there"
curl -fsS -X POST "$base/api/setup" -H 'Content-Type: application/json' \
	-d "{\"token\":\"$token\",\"email\":\"admin-$email\",\"password\":\"$password\"}" >/dev/null
echo "setup done"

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
*'# Hello [[World]]'*) echo "notes work" ;;
*) echo "unexpected content: $content"; exit 1 ;;
esac

# Admin panel: the admin adds an account, which then signs in.
admin_jar="$(mktemp)"
curl -fsS -c "$admin_jar" -X POST "$base/api/auth/login?useCookies=true" -H 'Content-Type: application/json' 	-d "{\"email\":\"admin-$email\",\"password\":\"$password\"}" >/dev/null
added="added-$email"
status=$(curl -sS -o /tmp/add-user.json -w '%{http_code} %{time_total}s' -b "$admin_jar" -X POST "$base/api/admin/users" 	-H 'Content-Type: application/json' -d "{\"email\":\"$added\",\"password\":\"$password\",\"isAdmin\":false}") || true
echo "add user: $status $(cat /tmp/add-user.json 2>/dev/null)"
case "$status" in
200*) ;;
*) docker logs --tail 60 "$container" 2>&1; exit 1 ;;
esac
curl -fsS -X POST "$base/api/auth/login?useCookies=true" -H 'Content-Type: application/json' 	-d "{\"email\":\"$added\",\"password\":\"$password\"}" >/dev/null

echo "smoke test passed"
