#!/usr/bin/env bash
# Local verification for Pulse (CRM) v1: spins up a throwaway Postgres 16
# cluster, applies the real migration + seed with Supabase stubs, and runs
# the RLS / fee assertions in scripts/crm-verify-local.sql.
# Usage: bash scripts/crm-verify-local.sh   (requires postgres 16 binaries)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
WORK="$(mktemp -d /tmp/pulse-pg.XXXXXX)"
PORT="${PULSE_PG_PORT:-54399}"

# Postgres refuses to run as root; drop to the postgres user when needed.
AS_PG=()
if [ "$(id -u)" = "0" ]; then
  chown -R postgres:postgres "$WORK"
  AS_PG=(su postgres -s /bin/bash -c)
fi

run_pg() {
  if [ "${#AS_PG[@]}" -gt 0 ]; then
    "${AS_PG[@]}" "$*"
  else
    bash -c "$*"
  fi
}

cleanup() {
  run_pg "'$PGBIN/pg_ctl' -D '$WORK/data' -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# Stage the SQL where the postgres user can read it (the repo home may not
# be traversable by that user).
mkdir -p "$WORK/sql/supabase/migrations"
cp "$REPO_ROOT/scripts/crm-verify-local.sql" "$WORK/sql/"
cp "$REPO_ROOT/supabase/migrations/20261203120000_crm_v1.sql" "$WORK/sql/supabase/migrations/"
cp "$REPO_ROOT/supabase/migrations/20261203123000_crm_v1_seed_antonio.sql" "$WORK/sql/supabase/migrations/"
cp "$REPO_ROOT/supabase/migrations/20261203140000_crm_v1_preship.sql" "$WORK/sql/supabase/migrations/"
if [ "$(id -u)" = "0" ]; then chown -R postgres:postgres "$WORK"; fi

run_pg "'$PGBIN/initdb' -D '$WORK/data' -U postgres --auth=trust" >/dev/null
run_pg "'$PGBIN/pg_ctl' -D '$WORK/data' -o '-p $PORT -k $WORK' -l '$WORK/log' -w start" >/dev/null

run_pg "cd '$WORK/sql' && '$PGBIN/psql' -h '$WORK' -p $PORT -U postgres -d postgres -f crm-verify-local.sql" 2>&1
echo "LOCAL VERIFY DONE (cluster removed)"
