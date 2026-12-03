"""Grant the staged RLS runtime role access after migration by the postgres owner."""

import os

import psycopg


def main() -> int:
    url = os.environ.get("BRAIN_MIGRATION_DATABASE_URL")
    if not url:
        raise RuntimeError("BRAIN_MIGRATION_DATABASE_URL requis")
    conninfo = url.replace("postgresql+psycopg://", "postgresql://")
    with psycopg.connect(conninfo) as connection:
        connection.execute(
            "REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM brain_app"
        )
        connection.execute("REVOKE CREATE ON SCHEMA public FROM brain_app")
        connection.execute("GRANT USAGE ON SCHEMA public TO brain_app")
        connection.execute(
            "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO brain_app"
        )
        connection.execute(
            "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO brain_app"
        )
        connection.execute(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
            "REVOKE ALL PRIVILEGES ON TABLES FROM brain_app"
        )
        connection.execute(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
            "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO brain_app"
        )
        connection.execute(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
            "GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO brain_app"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
