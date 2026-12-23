#!/bin/sh
# Creates the application and migration roles on first start (roles.sql).
set -eu
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"
: "${MIGRATE_DB_PASSWORD:?MIGRATE_DB_PASSWORD is required}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -v app_password="$APP_DB_PASSWORD" -v migrate_password="$MIGRATE_DB_PASSWORD" \
    -f /etc/postgresql/roles.sql
