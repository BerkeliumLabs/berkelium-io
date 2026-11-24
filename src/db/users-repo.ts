import crypto from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { asc, eq } from "drizzle-orm";
import { db, isMinimumMode, pgSchema, sqliteSchema } from "@/db";
import type { Role } from "@/lib/permissions";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: string;
  emailVerified: boolean;
  createdAt: Date;
}

type SqliteDb = ReturnType<
  typeof import("drizzle-orm/better-sqlite3").drizzle<typeof sqliteSchema>
>;
type PgDb = ReturnType<
  typeof import("drizzle-orm/node-postgres").drizzle<typeof pgSchema>
>;

export async function listUsers(): Promise<UserRecord[]> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    return sqliteDb
      .select({
        id: sqliteSchema.user.id,
        name: sqliteSchema.user.name,
        email: sqliteSchema.user.email,
        role: sqliteSchema.user.role,
        emailVerified: sqliteSchema.user.emailVerified,
        createdAt: sqliteSchema.user.createdAt,
      })
      .from(sqliteSchema.user)
      .orderBy(asc(sqliteSchema.user.createdAt));
  }

  const pgDb = db as PgDb;
  return pgDb
    .select({
      id: pgSchema.user.id,
      name: pgSchema.user.name,
      email: pgSchema.user.email,
      role: pgSchema.user.role,
      emailVerified: pgSchema.user.emailVerified,
      createdAt: pgSchema.user.createdAt,
    })
    .from(pgSchema.user)
    .orderBy(asc(pgSchema.user.createdAt));
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select({
        id: sqliteSchema.user.id,
        name: sqliteSchema.user.name,
        email: sqliteSchema.user.email,
        role: sqliteSchema.user.role,
        emailVerified: sqliteSchema.user.emailVerified,
        createdAt: sqliteSchema.user.createdAt,
      })
      .from(sqliteSchema.user)
      .where(eq(sqliteSchema.user.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select({
      id: pgSchema.user.id,
      name: pgSchema.user.name,
      email: pgSchema.user.email,
      role: pgSchema.user.role,
      emailVerified: pgSchema.user.emailVerified,
      createdAt: pgSchema.user.createdAt,
    })
    .from(pgSchema.user)
    .where(eq(pgSchema.user.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select({
        id: sqliteSchema.user.id,
        name: sqliteSchema.user.name,
        email: sqliteSchema.user.email,
        role: sqliteSchema.user.role,
        emailVerified: sqliteSchema.user.emailVerified,
        createdAt: sqliteSchema.user.createdAt,
      })
      .from(sqliteSchema.user)
      .where(eq(sqliteSchema.user.email, normalized))
      .limit(1);
    return rows[0] ?? null;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select({
      id: pgSchema.user.id,
      name: pgSchema.user.name,
      email: pgSchema.user.email,
      role: pgSchema.user.role,
      emailVerified: pgSchema.user.emailVerified,
      createdAt: pgSchema.user.createdAt,
    })
    .from(pgSchema.user)
    .where(eq(pgSchema.user.email, normalized))
    .limit(1);
  return rows[0] ?? null;
}

export async function createCredentialUser(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
}): Promise<UserRecord> {
  const userId = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const now = new Date();
  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    await sqliteDb.insert(sqliteSchema.user).values({
      id: userId,
      name: input.name.trim(),
      email: normalizedEmail,
      emailVerified: true,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    });
    await sqliteDb.insert(sqliteSchema.account).values({
      id: accountId,
      accountId: userId,
      providerId: "credential",
      userId,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    const pgDb = db as PgDb;
    await pgDb.insert(pgSchema.user).values({
      id: userId,
      name: input.name.trim(),
      email: normalizedEmail,
      emailVerified: true,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    });
    await pgDb.insert(pgSchema.account).values({
      id: accountId,
      accountId: userId,
      providerId: "credential",
      userId,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });
  }

  return {
    id: userId,
    name: input.name.trim(),
    email: normalizedEmail,
    role: input.role,
    emailVerified: true,
    createdAt: now,
  };
}

export async function deleteUserById(id: string): Promise<void> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    await sqliteDb.delete(sqliteSchema.user).where(eq(sqliteSchema.user.id, id));
    return;
  }

  const pgDb = db as PgDb;
  await pgDb.delete(pgSchema.user).where(eq(pgSchema.user.id, id));
}
