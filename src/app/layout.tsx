import type { Metadata } from "next";
import { TopNav } from "@/components/layout/TopNav";
import { getDefaultPaperId } from "@/lib/papers/manifest";
import "./globals.css";

export const metadata: Metadata = {
  title: "CET-4 Studio · 个人英语四级刷题与精读工作台",
  description: "本地优先的四级刷题、精听、点词查词、错题复盘与 Markdown 导出工作台",
};

const THEME_INIT_SCRIPT = `(function(){try{var r=localStorage.getItem('cet4-reading-prefs:v1');if(!r)return;var p=JSON.parse(r);var e=document.documentElement;if(p.theme==='paper'||p.theme==='sage'||p.theme==='dark')e.dataset.theme=p.theme;if(p.fontSize==='sm'||p.fontSize==='md'||p.fontSize==='lg')e.dataset.readingSize=p.fontSize;if(p.lineHeight==='compact'||p.lineHeight==='normal'||p.lineHeight==='relaxed')e.dataset.readingLeading=p.lineHeight;}catch(x){}})();`;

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
        <TopNav defaultPaperId={defaultPaperId} />
        <main className="w-full min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
