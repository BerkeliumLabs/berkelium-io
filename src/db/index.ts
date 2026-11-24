import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as pgSchema from "./schema.pg";
import * as sqliteSchema from "./schema.sqlite";

export const isMinimumMode = process.env.MINIMUM_INSTALLATION_MODE !== "false";
export const dbProvider: "sqlite" | "pg" = isMinimumMode ? "sqlite" : "pg";

function resolvePostgresConnectionString(): string {
  if (process.env.DATABASE_URL?.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  const host = process.env.POSTGRES_HOST?.trim();
  const user = process.env.POSTGRES_USER?.trim();
  const dbName = process.env.POSTGRES_DB?.trim();
  const password = process.env.POSTGRES_PASSWORD ?? "";
  const port = process.env.POSTGRES_PORT?.trim() || "5432";

  const missing: string[] = [];
  if (!host) missing.push("POSTGRES_HOST");
  if (!user) missing.push("POSTGRES_USER");
  if (!dbName) missing.push("POSTGRES_DB");

  if (missing.length > 0) {
    throw new Error(
      `MINIMUM_INSTALLATION_MODE=false requires PostgreSQL configuration. Set DATABASE_URL or provide: ${missing.join(", ")}.`,
    );
  }

  return `postgresql://${encodeURIComponent(user!)}:${encodeURIComponent(password)}@${host}:${port}/${dbName}`;
}

function createSqliteDb() {
  const sqlitePath = path.resolve(
    process.cwd(),
    process.env.DATABASE_SQLITE_PATH || "./data/berkelium.db",
  );
  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  const sqlite = new Database(sqlitePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzleSqlite(sqlite, { schema: sqliteSchema });
}

function createPgDb() {
  const connectionString = resolvePostgresConnectionString();
  const pool = new Pool({ connectionString });
  return drizzlePg(pool, { schema: pgSchema });
}

type SqliteDb = ReturnType<typeof createSqliteDb>;
type PgDb = ReturnType<typeof createPgDb>;

const globalForDb = globalThis as unknown as {
  __berkeliumDb?: SqliteDb | PgDb;
};

export const db: SqliteDb | PgDb =
  globalForDb.__berkeliumDb ??
  (isMinimumMode ? createSqliteDb() : createPgDb());

if (process.env.NODE_ENV !== "production") {
  globalForDb.__berkeliumDb = db;
}

export const schema = isMinimumMode ? sqliteSchema : pgSchema;
export { pgSchema, sqliteSchema };
