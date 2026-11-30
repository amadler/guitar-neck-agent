#!/bin/bash
set -euo pipefail

# Backup script for Guitar Neck PostgreSQL database
# Run daily via cron: 0 3 * * * /home/deploy/guitarneck/scripts/backup.sh

BACKUP_DIR=/home/deploy/guitarneck/backups
DATE=$(date +%Y-%m-%d_%H-%M)
RETENTION_DAYS=30

mkdir -p "$BACKUP_DIR/pg"

echo "[$(date)] Starting PostgreSQL backup..."

# pg_dumpall — backup wszystkich baz
docker compose exec -T postgres pg_dumpall -U guitarneck > "$BACKUP_DIR/pg/full_$DATE.sql"

# Kompresja
gzip "$BACKUP_DIR/pg/full_$DATE.sql"

# Usuń stare kopie (starsze niż RETENTION_DAYS)
find "$BACKUP_DIR/pg" -name "*.sql.gz" -mtime +$RETENTION_DAYS -delete

echo "[$(date)] Backup complete: full_$DATE.sql.gz"
echo "[$(date)] Disk usage: $(du -sh $BACKUP_DIR/pg | cut -f1)"