import crypto from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { db, isMinimumMode, pgSchema, sqliteSchema } from "@/db";
import { assertSafeProductionSecrets } from "@/lib/security-checks";

export const DEFAULT_SUPER_ADMIN_EMAIL = "admin@berkelium.local";
export const DEFAULT_SUPER_ADMIN_PASSWORD = "ChangeMe123!";
export const DEFAULT_SUPER_ADMIN_NAME = "Super Admin";

let seedPromise: Promise<void> | null = null;

/**
 * Idempotently seed the single `superadmin` account if none exists.
 * Safe under concurrent calls thanks to the DB partial unique index on `role = 'superadmin'`.
 */
export async function seedSuperAdmin(): Promise<void> {
  assertSafeProductionSecrets();
  const email = (
    process.env.SUPER_ADMIN_EMAIL?.trim() || DEFAULT_SUPER_ADMIN_EMAIL
  ).toLowerCase();
  const password =
    process.env.SUPER_ADMIN_PASSWORD?.trim() || DEFAULT_SUPER_ADMIN_PASSWORD;
  const name =
    process.env.SUPER_ADMIN_NAME?.trim() || DEFAULT_SUPER_ADMIN_NAME;

  if (isMinimumMode) {
    const sqliteDb = db as ReturnType<
      typeof import("drizzle-orm/better-sqlite3").drizzle<typeof sqliteSchema>
    >;
    const existing = await sqliteDb
      .select({ id: sqliteSchema.user.id })
      .from(sqliteSchema.user)
      .where(eq(sqliteSchema.user.role, "superadmin"))
      .limit(1);

    if (existing.length > 0) {
      return;
    }

    const userId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const now = new Date();
    const passwordHash = await hashPassword(password);

    try {
      await sqliteDb.insert(sqliteSchema.user).values({
        id: userId,
        name,
        email,
        emailVerified: true,
        role: "superadmin",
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
    } catch (err) {
      const stillMissing = await sqliteDb
        .select({ id: sqliteSchema.user.id })
        .from(sqliteSchema.user)
        .where(eq(sqliteSchema.user.role, "superadmin"))
        .limit(1);
      if (stillMissing.length === 0) {
        throw err;
      }
    }
    return;
  }

  const pgDb = db as ReturnType<
    typeof import("drizzle-orm/node-postgres").drizzle<typeof pgSchema>
  >;
  const existing = await pgDb
    .select({ id: pgSchema.user.id })
    .from(pgSchema.user)
    .where(eq(pgSchema.user.role, "superadmin"))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  const userId = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const now = new Date();
  const passwordHash = await hashPassword(password);

  try {
    await pgDb.insert(pgSchema.user).values({
      id: userId,
      name,
      email,
      emailVerified: true,
      role: "superadmin",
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
  } catch (err) {
    const stillMissing = await pgDb
      .select({ id: pgSchema.user.id })
      .from(pgSchema.user)
      .where(eq(pgSchema.user.role, "superadmin"))
      .limit(1);
    if (stillMissing.length === 0) {
      throw err;
    }
  }
}

export function ensureSuperAdminSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedSuperAdmin().catch((err) => {
      seedPromise = null;
      console.error("[berkelium.seed] Failed to seed superadmin:", err);
      throw err;
    });
  }
  return seedPromise;
}


export const DEFAULT_TENANT_NAME = "Default";
export const DEFAULT_TENANT_SLUG = "default";

let defaultTenantSeedPromise: Promise<void> | null = null;

/**
 * Idempotently seed the single `Default` tenant if none exists.
 * Safe under concurrent calls thanks to the DB partial unique index on `is_default`.
 */
export async function seedDefaultTenant(): Promise<void> {
  const now = new Date();
  if (isMinimumMode) {
    const sqliteDb = db as ReturnType<
      typeof import("drizzle-orm/better-sqlite3").drizzle<typeof sqliteSchema>
    >;
    const existing = await sqliteDb
      .select({ id: sqliteSchema.tenant.id })
      .from(sqliteSchema.tenant)
      .where(eq(sqliteSchema.tenant.isDefault, true))
      .limit(1);

    if (existing.length > 0) {
      return;
    }

    try {
      await sqliteDb.insert(sqliteSchema.tenant).values({
        id: crypto.randomUUID(),
        name: DEFAULT_TENANT_NAME,
        slug: DEFAULT_TENANT_SLUG,
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      const stillMissing = await sqliteDb
        .select({ id: sqliteSchema.tenant.id })
        .from(sqliteSchema.tenant)
        .where(eq(sqliteSchema.tenant.isDefault, true))
        .limit(1);
      if (stillMissing.length === 0) {
        throw err;
      }
    }
    return;
  }

  const pgDb = db as ReturnType<
    typeof import("drizzle-orm/node-postgres").drizzle<typeof pgSchema>
  >;
  const existing = await pgDb
    .select({ id: pgSchema.tenant.id })
    .from(pgSchema.tenant)
    .where(eq(pgSchema.tenant.isDefault, true))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  try {
    await pgDb.insert(pgSchema.tenant).values({
      id: crypto.randomUUID(),
      name: DEFAULT_TENANT_NAME,
      slug: DEFAULT_TENANT_SLUG,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    const stillMissing = await pgDb
      .select({ id: pgSchema.tenant.id })
      .from(pgSchema.tenant)
      .where(eq(pgSchema.tenant.isDefault, true))
      .limit(1);
    if (stillMissing.length === 0) {
      throw err;
    }
  }
}

export function ensureDefaultTenantSeeded(): Promise<void> {
  if (!defaultTenantSeedPromise) {
    defaultTenantSeedPromise = seedDefaultTenant().catch((err) => {
      defaultTenantSeedPromise = null;
      console.error("[berkelium.seed] Failed to seed default tenant:", err);
      throw err;
    });
  }
  return defaultTenantSeedPromise;
}
