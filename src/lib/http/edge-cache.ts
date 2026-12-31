interface CloudflareCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

function getDefaultEdgeCache(): CloudflareCacheLike | null {
  if (typeof caches === "undefined" || !caches) return null;
  const candidate = (caches as unknown as { default?: CloudflareCacheLike })
    .default;
  if (
    !candidate ||
    typeof candidate.match !== "function" ||
    typeof candidate.put !== "function"
  ) {
    return null;
  }
  return candidate;
}

/**
 * Looks up a GET response in Cloudflare Workers `caches.default` using a
 * normalized URL key (never mixing cookies or Authorization headers).
 * Silently returns null in Node/test environments where `caches.default` is absent.
 */
export async function matchEdgeCache(
  cacheUrl: string
): Promise<Response | null> {
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return null;
  try {
    const key = new Request(cacheUrl, { method: "GET" });
    const hit = await edgeCache.match(key);
    return hit ?? null;
  } catch {
    return null;
  }
}

/**
 * Stores a cloned 200 response in Cloudflare Workers `caches.default`.
 * Never throws or caches non-200 responses.
 */
export async function putEdgeCache(
  cacheUrl: string,
  response: Response
): Promise<void> {
  if (response.status !== 200) return;
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  try {
    const key = new Request(cacheUrl, { method: "GET" });
    await edgeCache.put(key, response.clone());
  } catch {
    // Cache write errors must never impact serving the response.
  }
}
