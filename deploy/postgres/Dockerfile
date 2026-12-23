# PostgreSQL 17 with WAL-G for continuous archiving (D-17).
# Pin the base image to a digest at release:
#   docker buildx imagetools inspect postgres:17-bookworm
FROM postgres:17-bookworm

# WAL-G release asset built on Ubuntu 22.04 (glibc 2.35, compatible with
# Debian bookworm). The published .sha256 is checked; record its value in the
# release notes and pin WALG_SHA256 once verified.
ARG WALG_VERSION=v3.0.11
ARG WALG_ASSET=wal-g-pg-22.04-amd64
ARG WALG_SHA256=""
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl libsodium23 libbrotli1 liblzo2-2; \
    rm -rf /var/lib/apt/lists/*; \
    cd /tmp; \
    curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/${WALG_ASSET}.tar.gz"; \
    curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/${WALG_ASSET}.tar.gz.sha256"; \
    sha256sum -c "${WALG_ASSET}.tar.gz.sha256"; \
    if [ -n "${WALG_SHA256}" ]; then echo "${WALG_SHA256}  ${WALG_ASSET}.tar.gz" | sha256sum -c -; fi; \
    tar -xzf "${WALG_ASSET}.tar.gz"; \
    install -m 0755 "${WALG_ASSET}" /usr/local/bin/wal-g; \
    rm -f /tmp/wal-g*; \
    wal-g --version

COPY postgresql.conf /etc/postgresql/postgresql.conf
COPY roles.sql /etc/postgresql/roles.sql
COPY 10-roles.sh /docker-entrypoint-initdb.d/10-roles.sh
COPY backup-loop.sh restore-pitr.sh /usr/local/bin/
RUN chmod 0755 /docker-entrypoint-initdb.d/10-roles.sh /usr/local/bin/backup-loop.sh /usr/local/bin/restore-pitr.sh
