#!/bin/bash
set -euo pipefail

# Restore script for Guitar Neck PostgreSQL database
# Usage: ./scripts/restore.sh <backup-file>

if [ $# -ne 1 ]; then
    echo "Usage: $0 <backup-file>"
    echo "Example: $0 /home/deploy/guitarneck/backups/pg/full_2026-11-30_03-00.sql.gz"
    exit 1
fi

BACKUP_FILE="$1"

if [ ! -f "$BACKUP_FILE" ]; then
    echo "Error: Backup file not found: $BACKUP_FILE"
    exit 1
fi

echo "[$(date)] Starting PostgreSQL restore from: $BACKUP_FILE"
echo "WARNING: This will OVERWRITE the current database!"
read -p "Are you sure? (yes/no): " CONFIRM

if [ "$CONFIRM" != "yes" ]; then
    echo "Restore cancelled."
    exit 0
fi

# Decompress and restore
if [[ "$BACKUP_FILE" == *.gz ]]; then
    gunzip -c "$BACKUP_FILE" | docker compose exec -T postgres psql -U guitarneck
else
    cat "$BACKUP_FILE" | docker compose exec -T postgres psql -U guitarneck
fi

echo "[$(date)] Restore complete!"