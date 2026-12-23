#!/usr/bin/env bash
# Release-image smoke test (CI "image" job). Starts the three images the way
# deploy/compose.production.yaml runs them: read-only root filesystems with
# tmpfs mounts, no capabilities, no-new-privileges and non-root users. Object
# storage is replaced by tmpfs folders and mail by the log driver; everything
# else is the production configuration. Checks that:
#   - the database image initialises with its least-privilege roles
#   - the migration image applies every migration as mingrove_migrate, and a
#     second run finds nothing to do
#   - the runtime image runs as uid 10001 and cannot change its own files
#   - the web container answers liveness and readiness (database, every
#     migration in the build applied, storage) as mingrove_app, and renders a
#     page with its security headers
#   - the worker container starts and writes its heartbeat
#
#   scripts/ci/image-smoke.sh <runtime-image> <migrate-image> <postgres-image>
set -euo pipefail

if [ "$#" -ne 3 ]; then
    echo "usage: $0 <runtime-image> <migrate-image> <postgres-image>" >&2
    exit 2
fi
RUNTIME_IMAGE=$1
MIGRATE_IMAGE=$2
POSTGRES_IMAGE=$3
NETWORK=mingrove-smoke
PORT=3999
BASE="http://127.0.0.1:${PORT}"
WORK=$(mktemp -d)
chmod 700 "$WORK"
HARDENED=(--cap-drop ALL --security-opt no-new-privileges:true)

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ]; then
        for name in smoke-postgres smoke-web smoke-worker; do
            echo "::group::docker logs ${name}"
            docker logs "$name" 2>&1 | tail -n 120 || true
            echo "::endgroup::"
        done
    fi
    docker rm -f smoke-web smoke-worker smoke-postgres >/dev/null 2>&1 || true
    docker network rm "$NETWORK" >/dev/null 2>&1 || true
    rm -rf "$WORK"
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

fail() {
    echo "FAIL: $*" >&2
    exit 1
}

secret() { openssl rand -hex 24; }
POSTGRES_PASSWORD=$(secret)
APP_DB_PASSWORD=$(secret)
MIGRATE_DB_PASSWORD=$(secret)

cat > "$WORK/postgres.env" <<EOF
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
POSTGRES_DB=mingrove
POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C.UTF-8 --data-checksums
APP_DB_PASSWORD=${APP_DB_PASSWORD}
MIGRATE_DB_PASSWORD=${MIGRATE_DB_PASSWORD}
EOF
cat > "$WORK/migrate.env" <<EOF
MIGRATION_DATABASE_URL=postgresql://mingrove_migrate:${MIGRATE_DB_PASSWORD}@smoke-postgres:5432/mingrove
EOF
cat > "$WORK/app.env" <<EOF
APP_ENV=production
APP_URL=https://mingrove.example
DATABASE_URL=postgresql://mingrove_app:${APP_DB_PASSWORD}@smoke-postgres:5432/mingrove
TRUSTED_PROXY_CIDRS=172.16.0.0/12
STORAGE_DRIVER=fs
STORAGE_FS_ROOT=/tmp/storage
JOURNAL_STORAGE_DRIVER=fs
JOURNAL_FS_ROOT=/tmp/journal
MAIL_DRIVER=log
LOG_LEVEL=info
EOF
node scripts/dev/generate-keys.mjs >> "$WORK/app.env"

docker network create "$NETWORK" >/dev/null

echo "== Database image: initialise the cluster and the roles"
docker run -d --name smoke-postgres --network "$NETWORK" --shm-size 256m \
    --env-file "$WORK/postgres.env" \
    "$POSTGRES_IMAGE" postgres -c config_file=/etc/postgresql/postgresql.conf >/dev/null
# The entrypoint's temporary init server listens on the socket only, so a TCP
# answer means initialisation finished.
wait_for "PostgreSQL" 120 docker exec smoke-postgres pg_isready -h 127.0.0.1 -U postgres -d mingrove
roles=$(docker exec smoke-postgres psql -U postgres -d mingrove -Atc \
    "SELECT string_agg(rolname, ',' ORDER BY rolname) FROM pg_roles WHERE rolname LIKE 'mingrove\_%'")
[ "$roles" = "mingrove_app,mingrove_migrate" ] || fail "unexpected roles: ${roles}"
docker exec smoke-postgres wal-g --version

echo "== Migration image: apply every migration as mingrove_migrate"
docker run --rm --network "$NETWORK" "${HARDENED[@]}" --env-file "$WORK/migrate.env" "$MIGRATE_IMAGE"
echo "== Migration image: a second run has nothing to apply"
docker run --rm --network "$NETWORK" "${HARDENED[@]}" --env-file "$WORK/migrate.env" "$MIGRATE_IMAGE" | tee "$WORK/migrate-again.log"
grep -q "No pending migrations to apply" "$WORK/migrate-again.log" || fail "the second migration run was not a no-op"

echo "== Runtime image: user and file permissions"
docker run --rm --entrypoint sh "$RUNTIME_IMAGE" -c '
    set -e
    [ "$(id -u)" = 10001 ] || { echo "runs as uid $(id -u)"; exit 1; }
    for path in /app/package.json /app/.next/server /app/node_modules/next/package.json /app/lib/server/config.ts; do
        if [ -w "$path" ]; then echo "$path is writable by the service user"; exit 1; fi
    done
    [ -w /app/.next/cache ] || { echo "/app/.next/cache is not writable"; exit 1; }
'

echo "== Web container"
docker run -d --name smoke-web --network "$NETWORK" "${HARDENED[@]}" \
    --read-only --tmpfs /tmp --tmpfs /app/.next/cache \
    --env-file "$WORK/app.env" -p "127.0.0.1:${PORT}:3000" "$RUNTIME_IMAGE" >/dev/null
wait_for "web liveness" 90 curl -fsS "${BASE}/api/health/live"
ready=$(curl -fsS "${BASE}/api/health/ready") || fail "readiness check failed"
grep -q '"ready"' <<< "$ready" || fail "unexpected readiness answer: ${ready}"
status=$(curl -sS -o "$WORK/login.html" -D "$WORK/login.headers" -w '%{http_code}' "${BASE}/login")
[ "$status" = 200 ] || fail "GET /login answered ${status}"
grep -qi "^content-security-policy: .*'nonce-" "$WORK/login.headers" || fail "no nonce-based CSP on /login"
grep -qi "^strict-transport-security: max-age=" "$WORK/login.headers" || fail "no HSTS on /login"
grep -qi "^x-content-type-options: nosniff" "$WORK/login.headers" || fail "no nosniff on /login"
status=$(curl -sS -o /dev/null -w '%{http_code}' -X PUT "${BASE}/login")
[ "$status" = 405 ] || fail "PUT /login answered ${status}"

echo "== Worker container"
docker run -d --name smoke-worker --network "$NETWORK" "${HARDENED[@]}" \
    --read-only --tmpfs /tmp \
    --env-file "$WORK/app.env" "$RUNTIME_IMAGE" node_modules/.bin/tsx scripts/worker.ts >/dev/null
wait_for "the worker heartbeat" 120 docker exec smoke-worker node -e "require('fs').statSync('/tmp/mingrove-worker-heartbeat')"
sleep 5
[ "$(docker inspect -f '{{.State.Running}}' smoke-worker)" = true ] || fail "the worker stopped"
[ "$(docker inspect -f '{{.State.Running}}' smoke-web)" = true ] || fail "the web container stopped"
worker_log=$(docker logs smoke-worker 2>&1)
if grep -q '"level":"error"' <<< "$worker_log"; then
    grep '"level":"error"' <<< "$worker_log" | head -n 20
    fail "the worker logged errors"
fi

echo "Image smoke test passed."
