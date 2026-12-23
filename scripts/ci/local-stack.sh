#!/usr/bin/env bash
# The local Docker stack, as a newcomer would run it (CI "image" job).
# Runs the commands of README.md, "Getting started", "With Docker", exactly as
# written there, on a clean checkout; then uses the running stack:
#   - the app reports ready (database, migrations, object storage)
#   - a seeded member's sign-in asks for authenticator enrollment
#   - a password reset email reaches Mailpit through the worker and SMTP
#   - the emailed link's token resets the password
#   - the worker ships the resulting privacy-journal entry to object storage
#   - the app's S3 adapter writes, reads and deletes a media object
#   - neither the web app nor the worker logged an error
#
#   scripts/ci/local-stack.sh      (needs Docker, curl, jq; refuses to touch an existing .env)
set -euo pipefail

BASE=http://localhost:3000
MAILPIT=http://localhost:8025
EMAIL=yahia@mingrove.test
DEV_PASSWORD="mingrove grove walk at dawn"
NEW_PASSWORD="ci reset $(openssl rand -hex 12)"

fail() {
    echo "FAIL: $*" >&2
    exit 1
}

if [ -e .env ]; then
    echo "A .env file exists; run this on a clean checkout (it creates and deletes .env)." >&2
    exit 2
fi

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ]; then
        echo "::group::docker compose ps"
        docker compose ps -a || true
        echo "::endgroup::"
        for service in migrate buckets web worker; do
            echo "::group::docker compose logs ${service}"
            docker compose logs --no-color --tail 150 "$service" || true
            echo "::endgroup::"
        done
    fi
    docker compose down -v --remove-orphans >/dev/null 2>&1 || true
    rm -f .env
    exit "$status"
}
trap cleanup EXIT

# wait_for <description> <seconds> <command...>
wait_for() {
    local description=$1 seconds=$2
    shift 2
    for _ in $(seq 1 "$seconds"); do
        if "$@" >/dev/null 2>&1; then return 0; fi
        sleep 1
    done
    echo "Timed out after ${seconds}s waiting for ${description}" >&2
    return 1
}

# post <path> <json> <output-file>: a browser-like JSON request; prints the status.
post() {
    curl -sS -o "$3" -w '%{http_code}' -X POST "${BASE}$1" \
        -H "Origin: ${BASE}" -H "X-Requested-With: mingrove" \
        -H "Accept: application/json" -H "Content-Type: application/json" \
        --data "$2"
}

echo "== README: Getting started, With Docker"
commands=$(awk '/^### With Docker/ { section = 1 } section && /^```sh/ { block = 1; next } block && /^```/ { exit } block' README.md)
[ -n "$commands" ] || fail "no command block under 'With Docker' in README.md"
printf '%s\n' "$commands"
bash -euo pipefail -c "$commands"

echo "== The app is ready"
wait_for "the web app to report ready" 180 curl -fsS "${BASE}/api/health/ready"
status=$(curl -sS -o /dev/null -w '%{http_code}' "${BASE}/login")
[ "$status" = 200 ] || fail "GET /login answered ${status}"

echo "== A seeded member signs in and is asked to enrol an authenticator"
body=$(mktemp)
status=$(post /api/auth/login "$(jq -cn --arg email "$EMAIL" --arg password "$DEV_PASSWORD" '{email: $email, password: $password}')" "$body")
[ "$status" = 200 ] || fail "sign-in answered ${status}: $(cat "$body")"
[ "$(jq -r '.data.next' "$body")" = ENROLL_MFA ] || fail "sign-in did not ask for authenticator enrollment: $(cat "$body")"

echo "== A password reset email arrives in Mailpit"
status=$(post /api/auth/forgot-password "$(jq -cn --arg email "$EMAIL" '{email: $email}')" "$body")
case "$status" in 2??) ;; *) fail "forgot-password answered ${status}: $(cat "$body")" ;; esac
wait_for "the reset email in Mailpit" 90 sh -c "curl -fsS '${MAILPIT}/api/v1/messages' | jq -e '.messages | length > 0'"
message=$(curl -fsS "${MAILPIT}/api/v1/messages" | jq -r '.messages[0].ID')
recipient=$(curl -fsS "${MAILPIT}/api/v1/messages" | jq -r '.messages[0].To[0].Address')
[ "$recipient" = "$EMAIL" ] || fail "the email went to ${recipient}"
text=$(curl -fsS "${MAILPIT}/api/v1/message/${message}" | jq -r '.Text')
token=$(grep -o "${BASE}/reset-password#token=[A-Za-z0-9_-]*" <<< "$text" | head -n 1 | sed 's/.*#token=//')
[ "${#token}" = 43 ] || fail "no reset link in the email"

echo "== The emailed link resets the password"
status=$(post /api/auth/reset-password "$(jq -cn --arg token "$token" --arg password "$NEW_PASSWORD" '{token: $token, newPassword: $password}')" "$body")
case "$status" in 2??) ;; *) fail "reset-password answered ${status}: $(cat "$body")" ;; esac
status=$(post /api/auth/login "$(jq -cn --arg email "$EMAIL" --arg password "$NEW_PASSWORD" '{email: $email, password: $password}')" "$body")
[ "$status" = 200 ] || fail "sign-in with the new password answered ${status}: $(cat "$body")"

echo "== The worker ships the privacy journal to object storage"
count_journal='
const { S3Client, ListObjectsV2Command } = require("@aws-sdk/client-s3")
const client = new S3Client({
    endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION, forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
})
client.send(new ListObjectsV2Command({ Bucket: process.env.JOURNAL_S3_BUCKET, Prefix: "privacy-journal/" }))
    .then(result => process.exit((result.KeyCount ?? 0) > 0 ? 0 : 1), () => process.exit(2))'
wait_for "a journal segment in the journal bucket" 90 docker compose exec -T web node -e "$count_journal"

echo "== The app's S3 adapter round-trips a media object in SeaweedFS"
# shellcheck disable=SC2016 # JavaScript template literals, not shell expansions
round_trip='
import { mediaStore } from "./lib/server/storage/store"
;(async () => {
    const store = mediaStore()
    const key = `ci/probe-${Date.now()}.txt`
    await store.put(key, Buffer.from("mingrove"), "text/plain")
    const back = await store.getBuffer(key)
    if (back?.toString() !== "mingrove") throw new Error(`read back ${String(back)}`)
    await store.delete(key)
    if (await store.getBuffer(key)) throw new Error("the object is still there after delete")
})().catch(error => { console.error(error); process.exit(1) })'
docker compose exec -T web node_modules/.bin/tsx -e "$round_trip"

echo "== No errors in the logs"
for service in web worker; do
    [ "$(docker compose ps --status running --services | grep -cx "$service")" = 1 ] || fail "${service} is not running"
    logs=$(docker compose logs --no-color "$service" 2>&1)
    if grep -q '"level":"error"' <<< "$logs"; then
        grep '"level":"error"' <<< "$logs" | head -n 20
        fail "${service} logged errors"
    fi
done
rm -f "$body"

echo "Local Docker stack works as the README describes."
