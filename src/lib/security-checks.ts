const DEFAULT_BETTER_AUTH_SECRET =
  "berkelium-dev-secret-change-in-production-min-32-chars";
const PLACEHOLDER_BETTER_AUTH_SECRET = "replace-with-a-32-char-random-secret";
const DEFAULT_SUPER_ADMIN_PASSWORD = "ChangeMe123!";

let warnedOnce = false;

/**
 * Validate BETTER_AUTH_SECRET and SUPER_ADMIN_PASSWORD against shipped defaults.
 * Throws in production runtime (skipped during `next build`); logs a warning once in development.
 */
export function assertSafeProductionSecrets(): void {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }

  const isProduction =
    process.env.APP_ENV === "production" ||
    process.env.NODE_ENV === "production";

  const secret = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  const secretInsecure =
    !secret ||
    secret === DEFAULT_BETTER_AUTH_SECRET ||
    secret === PLACEHOLDER_BETTER_AUTH_SECRET;

  const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD?.trim() ?? "";
  const passwordInsecure =
    !superAdminPassword ||
    superAdminPassword === DEFAULT_SUPER_ADMIN_PASSWORD;

  if (isProduction) {
    if (secretInsecure) {
      throw new Error(
        "BETTER_AUTH_SECRET must be set to a strong, non-default value in production.",
      );
    }
    if (passwordInsecure) {
      throw new Error(
        "SUPER_ADMIN_PASSWORD must be set to a non-default value in production.",
      );
    }
    return;
  }

  if (!warnedOnce) {
    warnedOnce = true;
    if (secretInsecure) {
      console.warn(
        "[berkelium] BETTER_AUTH_SECRET is unset or using the development default.",
      );
    }
    if (passwordInsecure) {
      console.warn(
        "[berkelium] SUPER_ADMIN_PASSWORD is unset or using the development default.",
      );
    }
  }
}
