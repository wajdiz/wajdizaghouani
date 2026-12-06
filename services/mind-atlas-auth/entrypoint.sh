#!/bin/sh
set -e
DATA=/pb/pb_data
mkdir -p "$DATA"
# Create or update the admin (superuser) account from Coolify variables, if both are set.
if [ -n "$PB_ADMIN_EMAIL" ] && [ -n "$PB_ADMIN_PASSWORD" ]; then
  /pb/pocketbase superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir="$DATA" \
    --migrationsDir=/pb/pb_migrations --hooksDir=/pb/pb_hooks >/dev/null
fi
exec /pb/pocketbase serve --http=0.0.0.0:8090 --dir="$DATA" \
  --migrationsDir=/pb/pb_migrations --hooksDir=/pb/pb_hooks \
  --origins="${PB_ORIGINS:-https://wajdizaghouani.com,https://www.wajdizaghouani.com}"
