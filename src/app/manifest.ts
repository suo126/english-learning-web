import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CET-4 Studio · 四级真题刷题与精读",
    short_name: "CET-4 Studio",
    description:
      "本地优先的四级刷题、精听、点词查词、错题复盘与 Markdown 导出工作台",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f3",
    theme_color: "#faf8f3",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/favicon.ico",
        sizes: "any",
      },
    ],
  };
}
