import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  // The site has no ISR revalidation: practice pages are prerendered at build time.
  // Serving those prerendered entries out of the Workers static assets keeps the
  // worker small and avoids needing a KV/R2 incremental-cache binding.
  incrementalCache: staticAssetsIncrementalCache,
});
