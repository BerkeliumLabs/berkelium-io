import { defineConfig } from "drizzle-kit";

const isMinimumMode = process.env.MINIMUM_INSTALLATION_MODE !== "false";

function getPostgresUrl(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  const host = process.env.POSTGRES_HOST ?? "localhost";
  const port = process.env.POSTGRES_PORT ?? "5432";
  const user = process.env.POSTGRES_USER ?? "postgres";
  const password = process.env.POSTGRES_PASSWORD ?? "";
  const db = process.env.POSTGRES_DB ?? "berkelium";
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${db}`;
}

export default defineConfig(
  isMinimumMode
    ? {
        dialect: "sqlite",
        schema: "./src/db/schema.sqlite.ts",
        out: "./drizzle/sqlite",
        dbCredentials: {
          url: process.env.DATABASE_SQLITE_PATH || "./data/berkelium.db",
        },
      }
    : {
        dialect: "postgresql",
        schema: "./src/db/schema.pg.ts",
        out: "./drizzle/pg",
        dbCredentials: {
          url: getPostgresUrl(),
        },
      },
);
