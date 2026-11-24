import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, isMinimumMode, pgSchema, sqliteSchema } from "@/db";

export const API_KEY_TOKEN_PREFIX = "bk_live_";

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  createdByUserId: string | null;
  name: string;
  keyPrefix: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface VerifiedApiKeyContext {
  valid: true;
  keyId: string;
  tenantId: string;
  tenantSlug: string;
  createdByUserId: string | null;
}

type SqliteDb = ReturnType<
  typeof import("drizzle-orm/better-sqlite3").drizzle<typeof sqliteSchema>
>;
type PgDb = ReturnType<
  typeof import("drizzle-orm/node-postgres").drizzle<typeof pgSchema>
>;

export function hashApiKey(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateApiKeyToken(): {
  plaintextKey: string;
  keyHash: string;
  keyPrefix: string;
} {
  const randomSecret = crypto.randomBytes(32).toString("base64url");
  const plaintextKey = `${API_KEY_TOKEN_PREFIX}${randomSecret}`;
  const keyHash = hashApiKey(plaintextKey);
  const keyPrefix = `${plaintextKey.slice(0, 12)}...${plaintextKey.slice(-4)}`;
  return { plaintextKey, keyHash, keyPrefix };
}

export async function listApiKeysForTenant(
  tenantId: string,
): Promise<ApiKeyRecord[]> {
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    return sqliteDb
      .select({
        id: sqliteSchema.apiKey.id,
        tenantId: sqliteSchema.apiKey.tenantId,
        createdByUserId: sqliteSchema.apiKey.createdByUserId,
        name: sqliteSchema.apiKey.name,
        keyPrefix: sqliteSchema.apiKey.keyPrefix,
        expiresAt: sqliteSchema.apiKey.expiresAt,
        revokedAt: sqliteSchema.apiKey.revokedAt,
        lastUsedAt: sqliteSchema.apiKey.lastUsedAt,
        createdAt: sqliteSchema.apiKey.createdAt,
      })
      .from(sqliteSchema.apiKey)
      .where(eq(sqliteSchema.apiKey.tenantId, tenantId))
      .orderBy(desc(sqliteSchema.apiKey.createdAt));
  }

  const pgDb = db as PgDb;
  return pgDb
    .select({
      id: pgSchema.apiKey.id,
      tenantId: pgSchema.apiKey.tenantId,
      createdByUserId: pgSchema.apiKey.createdByUserId,
      name: pgSchema.apiKey.name,
      keyPrefix: pgSchema.apiKey.keyPrefix,
      expiresAt: pgSchema.apiKey.expiresAt,
      revokedAt: pgSchema.apiKey.revokedAt,
      lastUsedAt: pgSchema.apiKey.lastUsedAt,
      createdAt: pgSchema.apiKey.createdAt,
    })
    .from(pgSchema.apiKey)
    .where(eq(pgSchema.apiKey.tenantId, tenantId))
    .orderBy(desc(pgSchema.apiKey.createdAt));
}

export async function createApiKeyForTenant(input: {
  tenantId: string;
  createdByUserId: string;
  name: string;
  expiresAt: Date | null;
}): Promise<{ record: ApiKeyRecord; plaintextKey: string }> {
  const id = crypto.randomUUID();
  const now = new Date();
  const { plaintextKey, keyHash, keyPrefix } = generateApiKeyToken();

  const record: ApiKeyRecord = {
    id,
    tenantId: input.tenantId,
    createdByUserId: input.createdByUserId,
    name: input.name.trim(),
    keyPrefix,
    expiresAt: input.expiresAt,
    revokedAt: null,
    lastUsedAt: null,
    createdAt: now,
  };

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    await sqliteDb.insert(sqliteSchema.apiKey).values({
      ...record,
      keyHash,
    });
    return { record, plaintextKey };
  }

  const pgDb = db as PgDb;
  await pgDb.insert(pgSchema.apiKey).values({
    ...record,
    keyHash,
  });
  return { record, plaintextKey };
}

export async function revokeApiKeyForTenant(
  tenantId: string,
  keyId: string,
): Promise<boolean> {
  const now = new Date();
  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const updated = await sqliteDb
      .update(sqliteSchema.apiKey)
      .set({ revokedAt: now })
      .where(
        and(
          eq(sqliteSchema.apiKey.id, keyId),
          eq(sqliteSchema.apiKey.tenantId, tenantId),
          isNull(sqliteSchema.apiKey.revokedAt),
        ),
      )
      .returning({ id: sqliteSchema.apiKey.id });
    return updated.length > 0;
  }

  const pgDb = db as PgDb;
  const updated = await pgDb
    .update(pgSchema.apiKey)
    .set({ revokedAt: now })
    .where(
      and(
        eq(pgSchema.apiKey.id, keyId),
        eq(pgSchema.apiKey.tenantId, tenantId),
        isNull(pgSchema.apiKey.revokedAt),
      ),
    )
    .returning({ id: pgSchema.apiKey.id });
  return updated.length > 0;
}

export async function verifyApiKeyToken(
  token: string,
): Promise<VerifiedApiKeyContext | null> {
  if (!token.startsWith(API_KEY_TOKEN_PREFIX)) {
    return null;
  }

  const keyHash = hashApiKey(token);
  const now = new Date();

  if (isMinimumMode) {
    const sqliteDb = db as SqliteDb;
    const rows = await sqliteDb
      .select({
        keyId: sqliteSchema.apiKey.id,
        tenantId: sqliteSchema.apiKey.tenantId,
        tenantSlug: sqliteSchema.tenant.slug,
        createdByUserId: sqliteSchema.apiKey.createdByUserId,
        expiresAt: sqliteSchema.apiKey.expiresAt,
        revokedAt: sqliteSchema.apiKey.revokedAt,
      })
      .from(sqliteSchema.apiKey)
      .innerJoin(
        sqliteSchema.tenant,
        eq(sqliteSchema.apiKey.tenantId, sqliteSchema.tenant.id),
      )
      .where(eq(sqliteSchema.apiKey.keyHash, keyHash))
      .limit(1);

    const row = rows[0];
    if (!row || row.revokedAt !== null) {
      return null;
    }
    if (row.expiresAt !== null && row.expiresAt <= now) {
      return null;
    }

    await sqliteDb
      .update(sqliteSchema.apiKey)
      .set({ lastUsedAt: now })
      .where(eq(sqliteSchema.apiKey.id, row.keyId));

    return {
      valid: true,
      keyId: row.keyId,
      tenantId: row.tenantId,
      tenantSlug: row.tenantSlug,
      createdByUserId: row.createdByUserId,
    };
  }

  const pgDb = db as PgDb;
  const rows = await pgDb
    .select({
      keyId: pgSchema.apiKey.id,
      tenantId: pgSchema.apiKey.tenantId,
      tenantSlug: pgSchema.tenant.slug,
      createdByUserId: pgSchema.apiKey.createdByUserId,
      expiresAt: pgSchema.apiKey.expiresAt,
      revokedAt: pgSchema.apiKey.revokedAt,
    })
    .from(pgSchema.apiKey)
    .innerJoin(
      pgSchema.tenant,
      eq(pgSchema.apiKey.tenantId, pgSchema.tenant.id),
    )
    .where(eq(pgSchema.apiKey.keyHash, keyHash))
    .limit(1);

  const row = rows[0];
  if (!row || row.revokedAt !== null) {
    return null;
  }
  if (row.expiresAt !== null && row.expiresAt <= now) {
    return null;
  }

  await pgDb
    .update(pgSchema.apiKey)
    .set({ lastUsedAt: now })
    .where(eq(pgSchema.apiKey.id, row.keyId));

  return {
    valid: true,
    keyId: row.keyId,
    tenantId: row.tenantId,
    tenantSlug: row.tenantSlug,
    createdByUserId: row.createdByUserId,
  };
}
