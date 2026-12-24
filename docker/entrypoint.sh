#!/bin/bash
# Starts the API and the web server; if either one stops, the container stops (and Docker restarts it).
set -uo pipefail

# Started as root (the default): make sure the app user owns /data, which may be a host folder or a volume
# created by someone else, then restart this script as that user. Started with --user: use /data as it is.
if [ "$(id -u)" = 0 ]; then
	mkdir -p /data
	if [ "$(stat -c %u /data)" != "$(id -u app)" ]; then
		echo "Giving the app user (uid $(id -u app)) ownership of /data"
		chown -R app:app /data
	fi
	exec setpriv --reuid=app --regid=app --init-groups "$0" "$@"
fi

if [ ! -w /data ]; then
	echo "error: /data is not writable by uid $(id -u). Fix the folder's owner on the host, or start the container as root." >&2
	exit 1
fi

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
