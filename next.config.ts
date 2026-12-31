import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Required by @opennextjs/cloudflare (and harmless elsewhere).
  output: "standalone",
  serverExternalPackages: ["@libsql/client"],
  async headers() {
    // Prevent Next.js 15 / OpenNext static prerendered HTML from being served with
    // `s-maxage=31536000` (1 year), while keeping `/_next/static/*` immutable and
    // leaving dynamic/personalized pages (`/review`, `/lab`) with `private, no-store`.
    const staticHtmlHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=0, must-revalidate",
      },
    ];
    const labNoIndexHeaders = [
      {
        key: "X-Robots-Tag",
        value: "noindex, nofollow",
      },
    ];
    return [
      {
        source: "/",
        headers: staticHtmlHeaders,
      },
      {
        source: "/practice/:path*",
        headers: staticHtmlHeaders,
      },
      {
        source: "/drill",
        headers: staticHtmlHeaders,
      },
      {
        source: "/login",
        headers: staticHtmlHeaders,
      },
      {
        source: "/lab",
        headers: labNoIndexHeaders,
      },
      {
        source: "/lab/:path*",
        headers: labNoIndexHeaders,
      },
      {
        source: "/api/lab/:path*",
        headers: labNoIndexHeaders,
      },
    ];
  },
  outputFileTracingIncludes: {
    // Papers, reviews, and translations are read from the R2 `CONTENT` bucket on
    // Workers and from `process.cwd()/content` locally, so do not trace them here.
    "/api/*": [
      "./content/audio-manifest.json",
      "./src/generated/papers-manifest.json",
      "./src/generated/sessions/*.json",
    ],
    // Static pages read the build-time manifest (and the sanitized session JSON).
    "/": ["./src/generated/papers-manifest.json"],
    "/review": ["./src/generated/papers-manifest.json"],
    "/practice/[paperId]": [
      "./src/generated/papers-manifest.json",
      "./src/generated/sessions/*.json",
    ],
  },
};

export default nextConfig;
