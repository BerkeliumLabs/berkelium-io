import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { db, isMinimumMode, pgSchema, sqliteSchema } from "@/db";
import { ensureDefaultTenantSeeded } from "@/db/seed";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantMemberRecord {
  id: string;
  tenantId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  createdAt: Date;
}

type SqliteDb = ReturnType<
  typeof import("drizzle-orm/better-sqlite3").drizzle<typeof sqliteSchema>
>;
type PgDb = ReturnType<
  typeof import("drizzle-orm/node-postgres").drizzle<typeof pgSchema>
>;

export function slugifyTenantName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function listAccessibleTenantsForUser(
  userId: string,
  role: string | undefined,
): Promise<TenantRecord[]> {
  await ensureDefaultTenantSeeded();

  const isAdmin = hasPermission(role, PERMISSIONS.TENANTS_MANAGE);

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    if (isAdmin) {
      return sqliteDb
        .select()
        .from(sqliteSchema.tenant)
        .orderBy(desc(sqliteSchema.tenant.isDefault), asc(sqliteSchema.tenant.name));
    }

    const memberships = await sqliteDb
      .select({ tenantId: sqliteSchema.tenantMembership.tenantId })
      .from(sqliteSchema.tenantMembership)
      .where(eq(sqliteSchema.tenantMembership.userId, userId));

    const memberIds = memberships.map((m) => m.tenantId);
    const whereClause =
      memberIds.length > 0
        ? or(
            eq(sqliteSchema.tenant.isDefault, true),
            inArray(sqliteSchema.tenant.id, memberIds),
          )
        : eq(sqliteSchema.tenant.isDefault, true);

    return sqliteDb
      .select()
      .from(sqliteSchema.tenant)
      .where(whereClause)
      .orderBy(desc(sqliteSchema.tenant.isDefault), asc(sqliteSchema.tenant.name));
  }

  const pgDb = db as PgDb;
  if (isAdmin) {
    return pgDb
      .select()
      .from(pgSchema.tenant)
      .orderBy(desc(pgSchema.tenant.isDefault), asc(pgSchema.tenant.name));
  }

  const memberships = await pgDb
    .select({ tenantId: pgSchema.tenantMembership.tenantId })
    .from(pgSchema.tenantMembership)
    .where(eq(pgSchema.tenantMembership.userId, userId));

  const memberIds = memberships.map((m) => m.tenantId);
  const whereClause =
    memberIds.length > 0
      ? or(
          eq(pgSchema.tenant.isDefault, true),
          inArray(pgSchema.tenant.id, memberIds),
        )
      : eq(pgSchema.tenant.isDefault, true);

  return pgDb
    .select()
    .from(pgSchema.tenant)
    .where(whereClause)
    .orderBy(desc(pgSchema.tenant.isDefault), asc(pgSchema.tenant.name));
}

export async function getTenantById(id: string): Promise<TenantRecord | null> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select()
      .from(sqliteSchema.tenant)
      .where(eq(sqliteSchema.tenant.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select()
    .from(pgSchema.tenant)
    .where(eq(pgSchema.tenant.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function findTenantBySlug(slug: string): Promise<TenantRecord | null> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select()
      .from(sqliteSchema.tenant)
      .where(eq(sqliteSchema.tenant.slug, slug))
      .limit(1);
    return rows[0] ?? null;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select()
    .from(pgSchema.tenant)
    .where(eq(pgSchema.tenant.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

export async function canUserAccessTenant(
  userId: string,
  role: string | undefined,
  tenantId: string,
): Promise<boolean> {
  const tenantRecord = await getTenantById(tenantId);
  if (!tenantRecord) {
    return false;
  }
  if (tenantRecord.isDefault || hasPermission(role, PERMISSIONS.TENANTS_MANAGE)) {
    return true;
  }

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select({ id: sqliteSchema.tenantMembership.id })
      .from(sqliteSchema.tenantMembership)
      .where(
        and(
          eq(sqliteSchema.tenantMembership.tenantId, tenantId),
          eq(sqliteSchema.tenantMembership.userId, userId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select({ id: pgSchema.tenantMembership.id })
    .from(pgSchema.tenantMembership)
    .where(
      and(
        eq(pgSchema.tenantMembership.tenantId, tenantId),
        eq(pgSchema.tenantMembership.userId, userId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function createTenant(input: {
  name: string;
  slug: string;
}): Promise<TenantRecord> {
  const id = crypto.randomUUID();
  const now = new Date();
  const record: TenantRecord = {
    id,
    name: input.name.trim(),
    slug: input.slug,
    isDefault: false,
    createdAt: now,
    updatedAt: now,
  };

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    await sqliteDb.insert(sqliteSchema.tenant).values(record);
    return record;
  }

  const pgDb = db as PgDb;
  await pgDb.insert(pgSchema.tenant).values(record);
  return record;
}

export async function updateTenant(input: {
  id: string;
  name: string;
  slug: string;
}): Promise<TenantRecord | null> {
  const now = new Date();
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .update(sqliteSchema.tenant)
      .set({ name: input.name.trim(), slug: input.slug, updatedAt: now })
      .where(eq(sqliteSchema.tenant.id, input.id))
      .returning();
    return rows[0] ?? null;
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .update(pgSchema.tenant)
    .set({ name: input.name.trim(), slug: input.slug, updatedAt: now })
    .where(eq(pgSchema.tenant.id, input.id))
    .returning();
  return rows[0] ?? null;
}

export async function deleteTenant(id: string): Promise<"deleted" | "not_found" | "is_default"> {
  const existing = await getTenantById(id);
  if (!existing) {
    return "not_found";
  }
  if (existing.isDefault) {
    return "is_default";
  }

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    await sqliteDb
      .delete(sqliteSchema.tenant)
      .where(eq(sqliteSchema.tenant.id, id));
    return "deleted";
  }

  const pgDb = db as PgDb;
  await pgDb.delete(pgSchema.tenant).where(eq(pgSchema.tenant.id, id));
  return "deleted";
}

export async function listTenantMembers(
  tenantId: string,
): Promise<TenantMemberRecord[]> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    return sqliteDb
      .select({
        id: sqliteSchema.tenantMembership.id,
        tenantId: sqliteSchema.tenantMembership.tenantId,
        userId: sqliteSchema.tenantMembership.userId,
        userName: sqliteSchema.user.name,
        userEmail: sqliteSchema.user.email,
        userRole: sqliteSchema.user.role,
        createdAt: sqliteSchema.tenantMembership.createdAt,
      })
      .from(sqliteSchema.tenantMembership)
      .innerJoin(
        sqliteSchema.user,
        eq(sqliteSchema.tenantMembership.userId, sqliteSchema.user.id),
      )
      .where(eq(sqliteSchema.tenantMembership.tenantId, tenantId))
      .orderBy(asc(sqliteSchema.user.name));
  }

  const pgDb = db as PgDb;
  return pgDb
    .select({
      id: pgSchema.tenantMembership.id,
      tenantId: pgSchema.tenantMembership.tenantId,
      userId: pgSchema.tenantMembership.userId,
      userName: pgSchema.user.name,
      userEmail: pgSchema.user.email,
      userRole: pgSchema.user.role,
      createdAt: pgSchema.tenantMembership.createdAt,
    })
    .from(pgSchema.tenantMembership)
    .innerJoin(
      pgSchema.user,
      eq(pgSchema.tenantMembership.userId, pgSchema.user.id),
    )
    .where(eq(pgSchema.tenantMembership.tenantId, tenantId))
    .orderBy(asc(pgSchema.user.name));
}

export async function addTenantMember(
  tenantId: string,
  userId: string,
): Promise<{ created: boolean }> {
  const now = new Date();
  const id = crypto.randomUUID();

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const existing = await sqliteDb
      .select({ id: sqliteSchema.tenantMembership.id })
      .from(sqliteSchema.tenantMembership)
      .where(
        and(
          eq(sqliteSchema.tenantMembership.tenantId, tenantId),
          eq(sqliteSchema.tenantMembership.userId, userId),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      return { created: false };
    }
    await sqliteDb.insert(sqliteSchema.tenantMembership).values({
      id,
      tenantId,
      userId,
      createdAt: now,
    });
    return { created: true };
  }

  const pgDb = db as PgDb;
  const existing = await pgDb
    .select({ id: pgSchema.tenantMembership.id })
    .from(pgSchema.tenantMembership)
    .where(
      and(
        eq(pgSchema.tenantMembership.tenantId, tenantId),
        eq(pgSchema.tenantMembership.userId, userId),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    return { created: false };
  }
  await pgDb.insert(pgSchema.tenantMembership).values({
    id,
    tenantId,
    userId,
    createdAt: now,
  });
  return { created: true };
}

export async function removeTenantMember(
  tenantId: string,
  userId: string,
): Promise<boolean> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const deleted = await sqliteDb
      .delete(sqliteSchema.tenantMembership)
      .where(
        and(
          eq(sqliteSchema.tenantMembership.tenantId, tenantId),
          eq(sqliteSchema.tenantMembership.userId, userId),
        ),
      )
      .returning({ id: sqliteSchema.tenantMembership.id });
    return deleted.length > 0;
  }

  const pgDb = db as PgDb;
  const deleted = await pgDb
    .delete(pgSchema.tenantMembership)
    .where(
      and(
        eq(pgSchema.tenantMembership.tenantId, tenantId),
        eq(pgSchema.tenantMembership.userId, userId),
      ),
    )
    .returning({ id: pgSchema.tenantMembership.id });
  return deleted.length > 0;
}
