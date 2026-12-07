import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Required by @opennextjs/cloudflare (and harmless elsewhere).
  output: "standalone",
  serverExternalPackages: ["@libsql/client"],
  outputFileTracingIncludes: {
    // Route handlers score an answer by reading exactly one paper/review file.
    "/api/*": [
      "./content/papers/**/paper.json",
      "./content/reviews/**/*.json",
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
