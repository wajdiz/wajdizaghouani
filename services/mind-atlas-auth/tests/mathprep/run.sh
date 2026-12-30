#!/bin/sh
# Math Prep tests. Starts a throwaway PocketBase with the real migrations and hooks and runs the API tests.
#   PB=/path/pocketbase sh run.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
SVC=$(cd "$HERE/../.." && pwd)
PB=${PB:-pocketbase}
TMP=$(mktemp -d)
export MP_API=http://127.0.0.1:8095
if curl -sf $MP_API/api/health >/dev/null 2>&1; then echo "Port 8095 is already in use. Stop that server first."; exit 1; fi
"$PB" superuser upsert admin@test.local AdminPass123 --dir="$TMP/data" --migrationsDir="$SVC/pb_migrations" --hooksDir="$SVC/pb_hooks" >/dev/null
"$PB" serve --http=127.0.0.1:8095 --dir="$TMP/data" --migrationsDir="$SVC/pb_migrations" --hooksDir="$SVC/pb_hooks" --origins="*" >"$TMP/server.log" 2>&1 &
PID=$!
for i in $(seq 1 50); do curl -sf $MP_API/api/health >/dev/null 2>&1 && break; sleep 0.2; done
node --test --test-concurrency=1 "$HERE/api.test.mjs" || { kill $PID; tail -40 "$TMP/server.log"; exit 1; }
kill $PID; wait $PID 2>/dev/null || true
echo "ALL MATH PREP TESTS PASSED"
