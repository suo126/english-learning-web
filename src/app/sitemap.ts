import type { MetadataRoute } from "next";
import {
  listVisibleManifestEntries,
  readPapersManifest,
} from "@/lib/papers/manifest";

function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.SITE_URL?.trim() ||
    "https://cet4.suobai.dpdns.org";
  return raw.replace(/\/+$/, "");
}

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteUrl();
  const manifest = readPapersManifest();
  const generatedAt = manifest.generatedAt
    ? new Date(manifest.generatedAt)
    : new Date();
  const papers = listVisibleManifestEntries();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: generatedAt,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/drill`,
      lastModified: generatedAt,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/review`,
      lastModified: generatedAt,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/login`,
      lastModified: generatedAt,
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];

  const paperRoutes: MetadataRoute.Sitemap = papers.map((paper) => ({
    url: `${baseUrl}/practice/${encodeURIComponent(paper.id)}`,
    lastModified: generatedAt,
    changeFrequency: "monthly",
    priority: paper.id === "sample-cet4" ? 0.6 : 0.8,
  }));

  return [...staticRoutes, ...paperRoutes];
}
