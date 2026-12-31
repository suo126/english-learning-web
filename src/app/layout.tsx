import type { Metadata, Viewport } from "next";
import { ObservabilityBoot } from "@/components/ObservabilityBoot";
import { TopNav } from "@/components/layout/TopNav";
import { getDefaultPaperId } from "@/lib/papers/manifest";
import "./globals.css";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  process.env.SITE_URL?.trim() ||
  "https://cet4.suobai.dpdns.org";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "CET-4 Studio",
  title: "CET-4 Studio · 个人英语四级刷题与精读工作台",
  description: "本地优先的四级刷题、精听、点词查词、错题复盘与 Markdown 导出工作台",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "CET-4 Studio",
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#faf8f3",
};

const THEME_INIT_SCRIPT = `(function(){try{var r=localStorage.getItem('cet4-reading-prefs:v1');if(!r)return;var p=JSON.parse(r);var e=document.documentElement;var c={paper:'#faf8f3',sage:'#eef4ed',dark:'#15171a'};if(p.theme==='paper'||p.theme==='sage'||p.theme==='dark'){e.dataset.theme=p.theme;var m=document.querySelector('meta[name="theme-color"]');if(m&&c[p.theme])m.setAttribute('content',c[p.theme]);}if(p.fontSize==='sm'||p.fontSize==='md'||p.fontSize==='lg')e.dataset.readingSize=p.fontSize;if(p.lineHeight==='compact'||p.lineHeight==='normal'||p.lineHeight==='relaxed')e.dataset.readingLeading=p.lineHeight;}catch(x){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const defaultPaperId = getDefaultPaperId();

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-screen w-full flex-col">
        <ObservabilityBoot />
        <TopNav defaultPaperId={defaultPaperId} />
        <main className="w-full min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
