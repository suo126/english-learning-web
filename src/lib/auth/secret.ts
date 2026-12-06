/**
 * Resolves the HMAC secret used to sign guest and account session cookies.
 */
export function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.TURSO_AUTH_TOKEN?.trim() ||
    "cet4-studio-local-dev-secret-change-me"
  );
}
