#!/bin/sh
set -eu

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=ON_ERROR_STOP=1 \
  --set=app_password="$POSTGRES_PASSWORD" <<'SQL'
CREATE ROLE brain_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'app_password';
ALTER DATABASE optimizer_brain OWNER TO brain_app;
GRANT ALL ON SCHEMA public TO brain_app;
SQL
