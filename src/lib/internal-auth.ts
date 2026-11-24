import crypto from "node:crypto";

const DEV_FALLBACK_SECRET =
  "berkelium-dev-secret-change-in-production-min-32-chars";

/**
 * Resolve the shared secret used for internal Next.js <-> FastAPI calls.
 */
export function getInternalApiSecret(): string {
  return (
    process.env.INTERNAL_API_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    DEV_FALLBACK_SECRET
  );
}

/**
 * Verify `X-Internal-Secret` in constant time using SHA-256 digests.
 */
export function verifyInternalSecret(providedSecret: string | null): boolean {
  if (!providedSecret) {
    return false;
  }
  const expected = getInternalApiSecret();
  const expectedDigest = crypto.createHash("sha256").update(expected).digest();
  const providedDigest = crypto
    .createHash("sha256")
    .update(providedSecret)
    .digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}
