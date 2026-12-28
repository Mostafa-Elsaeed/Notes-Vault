#!/bin/bash
# Starts the server. With "health": asks the running server whether it works, for Docker's health check.
set -uo pipefail

if [ "${1:-}" = health ]; then
	# The image has no curl; bash can open the connection itself.
	exec 3<>"/dev/tcp/127.0.0.1/${PORT:-3000}" || exit 1
	printf 'GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
	read -r _ status _ <&3
	[ "$status" = 200 ]
	exit
fi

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

cd /app && ASPNETCORE_URLS="http://*:${PORT:-3000}" exec dotnet NotesVault.Api.dll
