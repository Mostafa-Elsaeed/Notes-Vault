#!/bin/bash
# Runs the Android app in a started emulator against a new Notes Vault server in Docker.
# Usage: docker/android-test.sh <image>
set -euo pipefail
base=http://localhost:3000
email=phone@example.test
password='Phone-test-1!'

docker run -d --name app-android -p 3000:3000 "$1"
for _ in $(seq 1 60); do curl -fsS "$base/api/health" >/dev/null 2>&1 && break; sleep 2; done
token=$(docker logs app-android 2>&1 | awk '/enter this setup token/ { found = 1; next } found && NF && !done { print $1; done = 1 }')
curl -fsS -X POST "$base/api/setup" -H 'Content-Type: application/json' \
	-d "{\"token\":\"$token\",\"email\":\"$email\",\"password\":\"$password\"}" >/dev/null

cd "$(dirname "$0")/../android"
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -e server http://10.0.2.2:3000 -e email "$email" -e password "'$password'" \
	io.github.notesvault.test/androidx.test.runner.AndroidJUnitRunner | tee "${RUNNER_TEMP:-/tmp}/android-test.txt"
out="${RUNNER_TEMP:-/tmp}/android-screenshots"
mkdir -p "$out"
for name in sign-in workspace; do
	adb exec-out run-as io.github.notesvault cat "files/$name.png" >"$out/$name.png" || true
done
# "am instrument" also ends well when a test does not.
if ! grep -q '^OK (' "${RUNNER_TEMP:-/tmp}/android-test.txt"; then
	head -c 3000 "${RUNNER_TEMP:-/tmp}/android-test.txt" | awk 'BEGIN{ORS="%0A"} {print}' | sed 's/^/::error title=Android test::/'
	echo
	exit 1
fi
