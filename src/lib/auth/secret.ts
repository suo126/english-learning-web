/**
 * Resolves the HMAC secret used to sign guest and account session cookies.
 */
const DEV_AUTH_SECRET = "cet4-studio-local-dev-secret-change-me";

export function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET must be set in production");
  }
  return DEV_AUTH_SECRET;
}
