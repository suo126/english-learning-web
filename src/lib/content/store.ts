import path from "node:path";

/**
 * Runtime access to the site's static content (paper.json, reviews, translations).
 *
 * On Cloudflare Workers there is no writable/readable project directory, so the
 * JSON files are mirrored into the private R2 bucket bound as `CONTENT`.
 * Locally (next dev / next build / tsx scripts) the same keys are read from disk.
 *
 * Keys are always slash-separated and relative to the bucket root:
 *   papers/<paperId>/paper.json
 *   reviews/<paperId>.json
 *   translations/<paperId>.json
 */

const LOCAL_ROOTS: Record<string, string> = {
  papers: path.join(process.cwd(), "content", "papers"),
  reviews: path.join(process.cwd(), "content", "reviews"),
  translations: path.join(process.cwd(), "content", "translations"),
  "reading-analysis": path.join(process.cwd(), "content", "reading-analysis"),
};

interface R2ObjectLike {
  text(): Promise<string>;
}

interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
}

const cache = new Map<string, string | null>();
let cacheVersion = 0;

export function getContentCacheVersion(): number {
  return cacheVersion;
}

/**
 * Reads the Cloudflare context that @opennextjs/cloudflare installs on the global
 * object, without importing the adapter (which is only valid inside the Worker).
 */
function getContentBucket(): R2BucketLike | null {
  try {
    const ctx = (globalThis as unknown as Record<symbol, unknown>)[
      Symbol.for("__cloudflare-context__")
    ] as { env?: Record<string, unknown> } | undefined;
    const bucket = ctx?.env?.CONTENT as R2BucketLike | undefined;
    return bucket && typeof bucket.get === "function" ? bucket : null;
  } catch {
    return null;
  }
}

function isSafeKey(key: string): boolean {
  if (!key || key.startsWith("/") || key.includes("\\")) return false;
  const segments = key.split("/");
  return segments.every((s) => s.length > 0 && s !== "." && s !== "..");
}

async function readFromDisk(key: string): Promise<string | null> {
  const [root, ...rest] = key.split("/");
  const base = LOCAL_ROOTS[root];
  if (!base || rest.length === 0) return null;
  const fs = await import("node:fs/promises");
  try {
    return await fs.readFile(path.join(base, ...rest), "utf8");
  } catch {
    return null;
  }
}

/** Returns the raw text of a content file, or null when it does not exist. */
export async function readContentText(key: string): Promise<string | null> {
  if (!isSafeKey(key)) return null;
  if (cache.has(key)) return cache.get(key) ?? null;

  let raw: string | null = null;
  const bucket = getContentBucket();
  if (bucket) {
    try {
      const object = await bucket.get(key);
      raw = object ? await object.text() : null;
    } catch (err) {
      console.error(`[content] Failed to read R2 object "${key}":`, err);
      raw = null;
    }
  } else {
    raw = await readFromDisk(key);
  }

  if (raw !== null) cache.set(key, raw);
  return raw;
}

/** Test/utility hook: forget everything cached in this isolate. */
export function clearContentCache(): void {
  cache.clear();
  cacheVersion += 1;
}
