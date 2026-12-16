import crypto from "node:crypto";

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEYLEN = 32;
const SALT_BYTES = 16;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

async function pbkdf2Sha256Async(
  password: string,
  salt: Uint8Array,
  iterations: number,
  keylen: number
): Promise<Buffer> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    keylen * 8
  );
  return Buffer.from(derivedBits);
}

/**
 * Normalizes an email address by trimming surrounding whitespace and lowercasing.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Validates that an email address has a valid basic format and length.
 */
export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length > 0 && normalized.length <= 254 && EMAIL_RE.test(normalized);
}

/**
 * Validates password length (8-72 characters) and ensures it is not all whitespace.
 */
export function isValidPassword(password: string): boolean {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    password.length <= 72 &&
    password.trim().length > 0
  );
}

/**
 * Hashes a plaintext password using native Web Crypto PBKDF2-SHA256
 * (100,000 iterations, 16-byte random salt) — stays well within Cloudflare
 * Workers' 10ms CPU budget while remaining strong.
 * Format: pbkdf2$100000$<saltB64>$<hashB64>
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  const derived = await pbkdf2Sha256Async(
    password,
    salt,
    PBKDF2_ITERATIONS,
    PBKDF2_KEYLEN
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${Buffer.from(salt).toString("base64")}$${derived.toString("base64")}`;
}

/**
 * Verifies a plaintext password against a stored PBKDF2 or legacy scrypt hash
 * using timing-safe comparison.
 */
export async function verifyPassword(
  password: string,
  stored: string | null | undefined
): Promise<boolean> {
  if (!stored || typeof password !== "string" || password.length === 0 || password.length > 72) {
    return false;
  }

  const parts = stored.split("$");

  if (parts.length === 4 && parts[0] === "pbkdf2") {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 600_000) {
      return false;
    }
    try {
      const salt = Buffer.from(parts[2], "base64");
      const expected = Buffer.from(parts[3], "base64");
      if (salt.length === 0 || expected.length === 0) return false;
      const derived = await pbkdf2Sha256Async(
        password,
        new Uint8Array(salt),
        iterations,
        expected.length
      );
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n <= 1 ||
    r <= 0 ||
    p <= 0 ||
    n > 65536
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (salt.length === 0 || expected.length === 0) return false;

    const derived = await scryptAsync(password, salt, expected.length, {
      N: n,
      r,
      p,
    });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
