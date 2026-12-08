import type { Metadata } from "next";
import { TopNav } from "@/components/layout/TopNav";
import { getDefaultPaperId } from "@/lib/papers/manifest";
import "./globals.css";

export const metadata: Metadata = {
  title: "CET-4 Studio · 个人英语四级刷题与精读工作台",
  description: "本地优先的四级刷题、精听、点词查词、错题复盘与 Markdown 导出工作台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const defaultPaperId = getDefaultPaperId();

  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen w-full flex-col">
        <TopNav defaultPaperId={defaultPaperId} />
        <main className="w-full min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
