#!/bin/sh
# Daily WAL-G base backup at BACKUP_HOUR_UTC, then keep RETAIN_FULL_BACKUPS
# full backups (35 days, D-17). WAL segments are archived continuously by the
# server's archive_command. A failed run is logged with an ALERT line for the
# monitor and retried the next day.
set -u
hour="${BACKUP_HOUR_UTC:-02}"
retain="${RETAIN_FULL_BACKUPS:-35}"

log() {
    printf '{"level":"%s","time":"%s","msg":"%s"}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" "$2"
}

while true; do
    now=$(date -u +%s)
    next=$(date -u -d "$(date -u +%Y-%m-%d) ${hour}:00:00" +%s)
    [ "$next" -le "$now" ] && next=$((next + 86400))
    sleep $((next - now))
    log info "base backup starting"
    if wal-g backup-push "$PGDATA"; then
        log info "base backup finished"
        if wal-g delete retain FULL "$retain" --confirm; then
            log info "retention applied: ${retain} full backups"
        else
            log error "ALERT backup_retention_failed"
        fi
    else
        log error "ALERT backup_failed"
    fi
done
