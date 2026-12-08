import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Required by @opennextjs/cloudflare (and harmless elsewhere).
  output: "standalone",
  serverExternalPackages: ["@libsql/client"],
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
