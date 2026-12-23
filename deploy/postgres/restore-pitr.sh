#!/bin/sh
# Point-in-time restore into an empty data directory (docs/operations/restore.md).
#   restore-pitr.sh "2026-12-22 10:00:00+00"    recover up to that time
#   restore-pitr.sh latest                      recover all archived WAL
# Run inside the postgres image with the WAL-G environment and an empty PGDATA.
set -eu
target="${1:?usage: restore-pitr.sh <recovery target time | latest>}"
: "${PGDATA:?PGDATA is required}"
if [ -n "$(ls -A "$PGDATA" 2>/dev/null)" ]; then
    echo "PGDATA ($PGDATA) is not empty; restore into a new volume." >&2
    exit 1
fi
wal-g backup-fetch "$PGDATA" LATEST
touch "$PGDATA/recovery.signal"
{
    echo "restore_command = 'wal-g wal-fetch %f %p'"
    if [ "$target" != "latest" ]; then
        echo "recovery_target_time = '$target'"
        echo "recovery_target_action = 'promote'"
    fi
} >> "$PGDATA/postgresql.auto.conf"
chown -R postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"
echo "Base backup fetched. Start PostgreSQL; it replays WAL to the target and promotes."
