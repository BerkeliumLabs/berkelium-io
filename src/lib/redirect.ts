/**
 * Validate a callbackUrl so it can only redirect to a safe, relative same-origin path.
 * Rejects protocol-relative (`//`), backslash (`/\`), or absolute URLs (`http://`, `javascript:`).
 */
export function sanitizeCallbackUrl(
  raw: string | null | undefined,
  fallback = "/",
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;
  return trimmed;
}
