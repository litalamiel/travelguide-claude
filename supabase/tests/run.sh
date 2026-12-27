#!/usr/bin/env bash
# Tests the access rules on a throwaway local Postgres database. Needs psql and a server you can create databases on.
set -euo pipefail
cd "$(dirname "$0")/.."
db=tm_rules_$$
createdb "$db"; trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f tests/stub.sql -f accounts.sql -f accounts.sql -f payments.sql -f payments.sql 2>&1 | grep -v NOTICE || true
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f tests/security.sql -f tests/payments.sql 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //' | grep -v '^$'
