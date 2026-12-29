"use client";

import type { Breadcrumb, ErrorEvent, SeverityLevel } from "@sentry/browser";

const DEFAULT_PUBLIC_SENTRY_DSN =
  "https://61f146d10960b43f058832374a6d4603@o4512682745069568.ingest.us.sentry.io/4512682751885312";

const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "0.0.0.0",
]);

const SENSITIVE_KEY_PATTERN =
  /(?:^|[^a-z0-9])(pin|code|token|key|invite|password|secret|authorization|cookie|session)(?:[^a-z0-9]|$)/i;

const URL_BREADCRUMB_KEYS = ["url", "from", "to", "href", "location"] as const;

type SentryCaptureFn = (
  exception: unknown,
  context?: ClientExceptionContext,
) => unknown;

let initialized = false;
let initPromise: Promise<void> | null = null;
let captureExceptionFn: SentryCaptureFn | null = null;
let isInitializedFn: (() => boolean) | null = null;

export type ClientExceptionContext = {
  tags?: Record<string, string | number | boolean>;
  extra?: Record<string, unknown>;
  level?: SeverityLevel;
  fingerprint?: string[];
};

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_HOSTNAMES.has(normalized) || normalized.endsWith(".local");
}

function isLocalOrDevEnvironment(eventUrl?: string): boolean {
  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  if (typeof window !== "undefined" && window.location?.hostname) {
    if (isLocalHostname(window.location.hostname)) {
      return true;
    }
  }

  if (eventUrl) {
    try {
      const parsed = new URL(eventUrl);
      if (isLocalHostname(parsed.hostname)) {
        return true;
      }
    } catch {
      // Relative or malformed URL; rely on runtime location check above.
    }
  }

  return false;
}

function stripQueryFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return rawUrl;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.search = "";
      if (parsed.hash && SENSITIVE_KEY_PATTERN.test(parsed.hash)) {
        parsed.hash = "";
      }
      return parsed.toString();
    } catch {
      // Fall through to string-based stripping.
    }
  }

  const hashIdx = trimmed.indexOf("#");
  const withoutHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const hash = hashIdx === -1 ? "" : trimmed.slice(hashIdx);
  const queryIdx = withoutHash.indexOf("?");
  const basePath =
    queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);

  if (hash && !SENSITIVE_KEY_PATTERN.test(hash)) {
    return `${basePath}${hash}`;
  }
  return basePath;
}

function scrubMessageQueryStrings(message: string): string {
  return message.replace(
    /((?:https?:\/\/[^\s?#]+|\/[^\s?#]*))\?[^\s#]*/gi,
    "$1",
  );
}

function sanitizeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const sanitized: Breadcrumb = { ...breadcrumb };

  if (typeof sanitized.message === "string") {
    sanitized.message = scrubMessageQueryStrings(sanitized.message);
  }

  if (sanitized.data && typeof sanitized.data === "object") {
    const nextData: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(sanitized.data)) {
      const lowerKey = key.toLowerCase();

      if (
        lowerKey === "url.query" ||
        lowerKey === "url.fragment" ||
        lowerKey === "query_string" ||
        lowerKey === "headers" ||
        lowerKey === "cookies" ||
        SENSITIVE_KEY_PATTERN.test(key)
      ) {
        continue;
      }

      if (
        typeof value === "string" &&
        (URL_BREADCRUMB_KEYS as readonly string[]).includes(lowerKey)
      ) {
        nextData[key] = stripQueryFromUrl(value);
      } else {
        nextData[key] = value;
      }
    }

    sanitized.data = nextData;
  }

  return sanitized;
}

function sanitizeEvent(event: ErrorEvent): ErrorEvent | null {
  if (isLocalOrDevEnvironment(event.request?.url)) {
    return null;
  }

  if (event.request) {
    const nextRequest = { ...event.request };
    if (typeof nextRequest.url === "string") {
      nextRequest.url = stripQueryFromUrl(nextRequest.url);
    }
    delete nextRequest.query_string;
    delete nextRequest.headers;
    delete nextRequest.cookies;
    event.request = nextRequest;
  }

  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map(sanitizeBreadcrumb);
  }

  return event;
}

export function initObservability(): void {
  if (process.env.NEXT_RUNTIME || typeof window === "undefined") {
    return;
  }

  if (initialized || initPromise) {
    return;
  }

  const dsn =
    process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || DEFAULT_PUBLIC_SENTRY_DSN;

  initPromise = import("./observability-sentry-sdk")
    .then(({ captureException, init, isInitialized }) => {
      captureExceptionFn = captureException;
      isInitializedFn = isInitialized;

      if (isInitialized()) {
        initialized = true;
        return;
      }

      init({
        dsn,
        enabled: !isLocalOrDevEnvironment(),
        // Sentry v11 replaced `sendDefaultPii: false` with explicit `dataCollection` controls.
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        environment: process.env.NODE_ENV,
        maxBreadcrumbs: 20,
        tracesSampleRate: 0,
        ignoreErrors: [/ResizeObserver loop/i, /AbortError/i],
        beforeBreadcrumb(breadcrumb) {
          return sanitizeBreadcrumb(breadcrumb);
        },
        beforeSend(event) {
          return sanitizeEvent(event);
        },
      });
      initialized = true;
    })
    .catch(() => {
      // Observability initialization must never break application rendering.
      initPromise = null;
    });
}

function sendCapturedException(
  error: unknown,
  context?: ClientExceptionContext,
): void {
  if (!initialized || !captureExceptionFn || !isInitializedFn?.()) {
    return;
  }

  if (isLocalOrDevEnvironment()) {
    return;
  }

  try {
    captureExceptionFn(error, context);
  } catch {
    // Observability reporting must remain a safe no-op on failure.
  }
}

export function captureClientException(
  error: unknown,
  context?: ClientExceptionContext,
): void {
  if (typeof window === "undefined") {
    return;
  }

  if (isLocalOrDevEnvironment()) {
    return;
  }

  if (initialized) {
    sendCapturedException(error, context);
    return;
  }

  if (initPromise) {
    void initPromise.then(() => {
      sendCapturedException(error, context);
    });
  }
}
