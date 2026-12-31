import type { CloudflareOptions } from "@sentry/cloudflare";

const SENSITIVE_KEY_PATTERN =
  /(?:^|[^a-z0-9])(pin|code|token|key|invite|password|secret|authorization|cookie|session|lab)(?:[^a-z0-9]|$)/i;

const BLOCKED_DATA_KEYS = new Set([
  "url.query",
  "url.fragment",
  "query_string",
  "headers",
  "cookies",
  "request_body",
]);

const URL_BREADCRUMB_KEYS = new Set(["url", "from", "to", "href", "location"]);

const MAX_SANITIZE_DEPTH = 4;

export interface ServerSentryRequestLike {
  url?: string;
  method?: string;
  query_string?: unknown;
  cookies?: unknown;
  headers?: unknown;
  data?: unknown;
  fragment?: unknown;
  env?: unknown;
}

export interface ServerSentryBreadcrumbLike {
  message?: string;
  data?: Record<string, unknown>;
}

export interface ServerSentryExceptionValueLike {
  type?: string;
  value?: string;
}

export interface ServerSentryEventLike {
  request?: ServerSentryRequestLike;
  user?: unknown;
  message?: string;
  exception?: {
    values?: ServerSentryExceptionValueLike[];
  };
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  breadcrumbs?: ServerSentryBreadcrumbLike[];
}

export interface Server5xxInfo {
  status: number;
  method: string;
  path: string;
  route: string;
  message: string;
  tags: Record<string, string>;
  fingerprint: string[];
}

/**
 * Resolves the server-side Sentry DSN strictly from `env.SENTRY_DSN`.
 * Never falls back to `NEXT_PUBLIC_SENTRY_DSN` or any hardcoded default.
 */
export function resolveServerSentryDsn(env: unknown): string | null {
  if (!env || typeof env !== "object") {
    return null;
  }
  const raw = (env as Record<string, unknown>).SENTRY_DSN;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds Cloudflare Sentry SDK options from the Worker `env`.
 * When `SENTRY_DSN` is absent or empty, returns `{ enabled: false }` so the SDK
 * does not initialize or issue any network requests.
 */
export function buildServerSentryOptions(env: unknown): CloudflareOptions {
  const dsn = resolveServerSentryDsn(env);
  const dataCollection: NonNullable<CloudflareOptions["dataCollection"]> = {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  };

  if (!dsn) {
    return {
      enabled: false,
      dsn: undefined,
      tracesSampleRate: 0,
      dataCollection,
      beforeSend: sanitizeServerSentryEvent,
    };
  }

  return {
    dsn,
    enabled: true,
    environment: "production",
    tracesSampleRate: 0,
    dataCollection,
    maxBreadcrumbs: 10,
    ignoreErrors: [/ResizeObserver loop/i, /AbortError/i],
    beforeSend: sanitizeServerSentryEvent,
  };
}

/**
 * Only HTTP 5xx integer status codes (500–599) should be reported as server errors.
 */
export function shouldCaptureServerStatus(status: number): boolean {
  return Number.isInteger(status) && status >= 500 && status <= 599;
}

/**
 * Removes query parameters and hash fragments from an absolute URL or relative path.
 */
export function stripUrlQueryAndHash(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return rawUrl;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.search = "";
      parsed.hash = "";
      parsed.username = "";
      parsed.password = "";
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      // Fall through to delimiter truncation.
    }
  }

  const queryIdx = trimmed.indexOf("?");
  const hashIdx = trimmed.indexOf("#");
  let cutIdx = -1;
  if (queryIdx !== -1 && hashIdx !== -1) {
    cutIdx = Math.min(queryIdx, hashIdx);
  } else if (queryIdx !== -1) {
    cutIdx = queryIdx;
  } else if (hashIdx !== -1) {
    cutIdx = hashIdx;
  }

  return cutIdx === -1 ? trimmed : trimmed.slice(0, cutIdx);
}

/**
 * Strips URL query/hash segments and residual secret fragments from free-form text.
 */
export function scrubSensitiveText(text: string): string {
  return text
    .replace(/((?:https?:\/\/|\/)[^\s?#"']*)[?#][^\s"'<>]*/gi, "$1")
    .replace(
      /#(?:invite|code|token|key|secret|password|pin|session)=[^\s"'<>]*/gi,
      "",
    );
}

function isSensitiveDataKey(key: string): boolean {
  const lower = key.toLowerCase();
  return BLOCKED_DATA_KEYS.has(lower) || SENSITIVE_KEY_PATTERN.test(key);
}

function sanitizeValue(
  value: unknown,
  depth: number,
  treatUrlKeys: boolean,
): unknown {
  if (typeof value === "string") {
    return scrubSensitiveText(value);
  }

  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (depth >= MAX_SANITIZE_DEPTH) {
    return "[Truncated]";
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, treatUrlKeys));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveDataKey(key)) {
      continue;
    }
    if (
      treatUrlKeys &&
      typeof entry === "string" &&
      URL_BREADCRUMB_KEYS.has(key.toLowerCase())
    ) {
      out[key] = stripUrlQueryAndHash(entry);
    } else {
      out[key] = sanitizeValue(entry, depth + 1, treatUrlKeys);
    }
  }
  return out;
}

function sanitizeRecord(
  record: Record<string, unknown>,
  treatUrlKeys: boolean,
): Record<string, unknown> {
  return sanitizeValue(record, 0, treatUrlKeys) as Record<string, unknown>;
}

function sanitizeBreadcrumb(
  breadcrumb: ServerSentryBreadcrumbLike,
): ServerSentryBreadcrumbLike {
  if (!breadcrumb || typeof breadcrumb !== "object") {
    return breadcrumb;
  }
  const next: ServerSentryBreadcrumbLike = { ...breadcrumb };
  if (typeof next.message === "string") {
    next.message = scrubSensitiveText(next.message);
  }
  if (next.data && typeof next.data === "object" && !Array.isArray(next.data)) {
    next.data = sanitizeRecord(next.data, true);
  }
  return next;
}

/**
 * Strictly scrubs PII, credentials, cookies, headers, request bodies, and URL
 * query/hash strings from outgoing Sentry events. Always returns an object and never throws.
 */
export function sanitizeServerSentryEvent<T extends ServerSentryEventLike>(
  event: T,
): T {
  if (!event || typeof event !== "object") {
    return {} as T;
  }

  try {
    const next: T = { ...event };

    if (next.request && typeof next.request === "object") {
      const nextRequest: ServerSentryRequestLike = { ...next.request };
      if (typeof nextRequest.url === "string") {
        nextRequest.url = stripUrlQueryAndHash(nextRequest.url);
      }
      delete nextRequest.query_string;
      delete nextRequest.cookies;
      delete nextRequest.headers;
      delete nextRequest.data;
      delete nextRequest.fragment;
      delete nextRequest.env;
      next.request = nextRequest;
    }

    delete next.user;

    if (typeof next.message === "string") {
      next.message = scrubSensitiveText(next.message);
    }

    if (next.exception && typeof next.exception === "object") {
      const nextException = { ...next.exception };
      if (Array.isArray(nextException.values)) {
        nextException.values = nextException.values.map((item) => {
          if (!item || typeof item !== "object") {
            return item;
          }
          const nextItem = { ...item };
          if (typeof nextItem.value === "string") {
            nextItem.value = scrubSensitiveText(nextItem.value);
          }
          return nextItem;
        });
      }
      next.exception = nextException;
    }

    if (
      next.extra &&
      typeof next.extra === "object" &&
      !Array.isArray(next.extra)
    ) {
      next.extra = sanitizeRecord(next.extra, false);
    }

    if (
      next.contexts &&
      typeof next.contexts === "object" &&
      !Array.isArray(next.contexts)
    ) {
      next.contexts = sanitizeRecord(next.contexts, false);
    }

    if (Array.isArray(next.breadcrumbs)) {
      next.breadcrumbs = next.breadcrumbs.map(sanitizeBreadcrumb);
    }

    return next;
  } catch {
    return event;
  }
}

function isDynamicPathSegment(segment: string): boolean {
  return (
    /^\d+$/.test(segment) ||
    /^cet4-/i.test(segment) ||
    /^sample-/i.test(segment) ||
    /^[0-9a-f]{8,}$/i.test(segment)
  );
}

/**
 * Normalizes dynamic URL path segments (numeric IDs, `cet4-*`, `sample-*`,
 * >=8-char hex tokens) to `:id` for stable Sentry grouping.
 */
export function normalizeRoutePath(pathname: string): string {
  const clean = stripUrlQueryAndHash(pathname).trim();
  if (!clean || clean === "/") {
    return "/";
  }
  const normalized = clean.startsWith("/") ? clean : `/${clean}`;
  const segments = normalized.split("/").map((seg) => {
    if (!seg) return "";
    return isDynamicPathSegment(seg) ? ":id" : seg;
  });
  return segments.join("/") || "/";
}

function extractSafePathname(rawUrl: string): string {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.pathname || "/";
  } catch {
    const stripped = stripUrlQueryAndHash(trimmed);
    if (!stripped) {
      return "/";
    }
    return stripped.startsWith("/") ? stripped : `/${stripped}`;
  }
}

/**
 * Builds structured Sentry reporting metadata for HTTP 5xx responses.
 * Returns `null` for any non-5xx status code.
 */
export function buildServer5xxInfo(
  status: number,
  method: string,
  url: string,
): Server5xxInfo | null {
  if (!shouldCaptureServerStatus(status)) {
    return null;
  }

  const normalizedMethod =
    typeof method === "string" && method.trim()
      ? method.trim().toUpperCase()
      : "GET";
  const path = extractSafePathname(url);
  const route = normalizeRoutePath(path);

  return {
    status,
    method: normalizedMethod,
    path,
    route,
    message: `HTTP ${status} on ${normalizedMethod} ${path}`,
    tags: {
      http_status: String(status),
      http_method: normalizedMethod,
      route,
    },
    fingerprint: ["server-5xx", String(status), normalizedMethod, route],
  };
}

/**
 * Wraps a Cloudflare Worker `fetch` handler to report HTTP 5xx responses via `report`
 * when `isEnabled(env)` is true. Unhandled exceptions thrown by `baseFetch` propagate
 * unchanged so outer instrumentation (e.g. `Sentry.withSentry`) captures them.
 */
export function createObservedFetch(
  baseFetch: (
    request: Request,
    env: unknown,
    ctx: unknown,
  ) => Promise<Response> | Response,
  report: (info: Server5xxInfo) => void,
  isEnabled: (env: unknown) => boolean = () => true,
): (request: Request, env: unknown, ctx: unknown) => Promise<Response> {
  return async (request, env, ctx) => {
    const response = await baseFetch(request, env, ctx);

    if (response && shouldCaptureServerStatus(response.status)) {
      let enabled = false;
      try {
        enabled = Boolean(isEnabled(env));
      } catch {
        enabled = false;
      }

      if (enabled) {
        const info = buildServer5xxInfo(
          response.status,
          request?.method ?? "GET",
          request?.url ?? "/",
        );
        if (info) {
          try {
            report(info);
          } catch {
            // Reporting failures must never disrupt the HTTP response.
          }
        }
      }
    }

    return response;
  };
}
