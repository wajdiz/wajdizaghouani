#!/bin/sh
# Household app tests. Starts a throwaway PocketBase with the real migrations and hooks,
# runs the API tests, restarts the server, checks persistence, then runs the browser tests.
#   HH_SEED=/path/household_seed_v18.json HH_CATALOG=/path/task_catalog_v18.json PB=/path/pocketbase sh run.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
SVC=$(cd "$HERE/../.." && pwd)
SITE=$(cd "$SVC/../../sites/household" && pwd)
PB=${PB:-pocketbase}
: "${HH_SEED:?set HH_SEED to the private household_seed_v18.json}"
: "${HH_CATALOG:?set HH_CATALOG to task_catalog_v18.json}"
TMP=$(mktemp -d)
export HH_API=http://127.0.0.1:8097 HH_STATE=$TMP/state.json HH_SEED HH_CATALOG
start() {
  if curl -sf $HH_API/api/health >/dev/null 2>&1; then echo "Port 8097 is already in use. Stop that server first."; exit 1; fi
  HH_TEST_MODE=1 HH_NTFY_URL=http://127.0.0.1:8099 HH_OWNER_EMAILS=owner@test.local,other@test.local,wife@test.local "$PB" serve --http=127.0.0.1:8097 --dir="$TMP/data" \
    --migrationsDir="$SVC/pb_migrations" --hooksDir="$SVC/pb_hooks" --origins="*" >>"$TMP/server.log" 2>&1 &
  PID=$!
  for i in $(seq 1 50); do curl -sf $HH_API/api/health >/dev/null 2>&1 && return 0; sleep 0.2; done
  echo "server did not start"; cat "$TMP/server.log"; exit 1
}
"$PB" superuser upsert admin@test.local AdminPass123 --dir="$TMP/data" --migrationsDir="$SVC/pb_migrations" --hooksDir="$SVC/pb_hooks" >/dev/null
start
node --test --test-concurrency=1 "$HERE/api.test.mjs" || { kill $PID; tail -50 "$TMP/server.log"; exit 1; }
kill $PID; wait $PID 2>/dev/null || true
start
node --test "$HERE/persist.test.mjs" || { kill $PID; exit 1; }
if [ "${HH_SKIP_BROWSER:-0}" != "1" ]; then
  HH_SITE="$SITE" NODE_PATH="${NODE_PATH:-$(npm root -g)}" node --test --test-concurrency=1 "$HERE/browser.test.mjs" || { kill $PID; tail -30 "$TMP/server.log"; exit 1; }
fi
kill $PID; wait $PID 2>/dev/null || true
cp "$TMP"/print_*.pdf "${HH_OUT:-$TMP}/" 2>/dev/null || true
echo "ALL HOUSEHOLD TESTS PASSED (temp files: $TMP)"
