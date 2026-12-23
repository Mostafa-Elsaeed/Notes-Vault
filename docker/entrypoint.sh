#!/bin/bash
# Starts the API and the web server; if either one stops, the container stops (and Docker restarts it).
set -uo pipefail

(cd /app/api && ASPNETCORE_URLS=http://127.0.0.1:5213 exec dotnet NotesVault.Api.dll) &
api=$!

(cd /app/web && HOSTNAME=0.0.0.0 exec node server.js) &
web=$!

shutdown() {
	kill -TERM "$api" "$web" 2>/dev/null
}
trap shutdown TERM INT

wait -n "$api" "$web"
status=$?
shutdown
wait
exit "$status"
