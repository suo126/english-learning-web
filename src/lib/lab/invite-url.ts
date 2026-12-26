export interface ParsedInviteUrl {
  /** Extracted invite code (fragment `#invite=` takes precedence over legacy `?invite=`). */
  code: string | null;
  /** True if an `invite` parameter was present in either fragment or query string. */
  found: boolean;
  /** Source of the extracted invite code, if any. */
  source: "hash" | "query" | null;
  /** Query string (including leading `?` or empty) with `invite` removed. */
  cleanedSearch: string;
  /** Hash string (including leading `#` or empty) with `invite` removed. */
  cleanedHash: string;
}

/**
 * Parses and strips `invite` from both URL fragment (`#invite=...`) and legacy
 * query string (`?invite=...`). Fragment is preferred because it is never sent
 * to servers, CDN logs, or Referer headers.
 */
export function extractAndStripInviteFromUrl(
  search: string,
  hash: string
): ParsedInviteUrl {
  let hashFound = false;
  let hashCode: string | null = null;
  let cleanedHash = hash;

  const rawHashBody = hash.startsWith("#") ? hash.slice(1) : hash;
  if (rawHashBody && /(?:^|&)invite(?:=|$)/i.test(rawHashBody)) {
    const hashParams = new URLSearchParams(rawHashBody);
    for (const key of Array.from(hashParams.keys())) {
      if (key.toLowerCase() === "invite") {
        if (!hashFound) {
          hashCode = hashParams.get(key);
          hashFound = true;
        }
        hashParams.delete(key);
      }
    }
    const nextHashBody = hashParams.toString();
    cleanedHash = nextHashBody ? `#${nextHashBody}` : "";
  }

  let queryFound = false;
  let queryCode: string | null = null;
  let cleanedSearch = search;

  const rawSearchBody = search.startsWith("?") ? search.slice(1) : search;
  if (rawSearchBody) {
    const queryParams = new URLSearchParams(rawSearchBody);
    for (const key of Array.from(queryParams.keys())) {
      if (key.toLowerCase() === "invite") {
        if (!queryFound) {
          queryCode = queryParams.get(key);
          queryFound = true;
        }
        queryParams.delete(key);
      }
    }
    if (queryFound) {
      const nextQueryBody = queryParams.toString();
      cleanedSearch = nextQueryBody ? `?${nextQueryBody}` : "";
    }
  }

  const found = hashFound || queryFound;
  const source = hashFound ? "hash" : queryFound ? "query" : null;
  const code = hashFound ? hashCode : queryFound ? queryCode : null;

  return {
    code,
    found,
    source,
    cleanedSearch,
    cleanedHash,
  };
}

/**
 * Reads any invite token from the current window URL (`#invite=` or `?invite=`)
 * and immediately strips it via `history.replaceState` so it never lingers in
 * the address bar, tab switches, or browser history.
 */
export function consumeAndStripWindowInvite(): ParsedInviteUrl {
  if (typeof window === "undefined") {
    return {
      code: null,
      found: false,
      source: null,
      cleanedSearch: "",
      cleanedHash: "",
    };
  }
  const parsed = extractAndStripInviteFromUrl(
    window.location.search,
    window.location.hash
  );
  if (parsed.found) {
    const nextUrl = `${window.location.pathname}${parsed.cleanedSearch}${parsed.cleanedHash}`;
    window.history.replaceState(window.history.state, "", nextUrl);
  }
  return parsed;
}
