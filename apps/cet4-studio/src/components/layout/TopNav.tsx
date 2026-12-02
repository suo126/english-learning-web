"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenCheck, BookmarkCheck, Library } from "lucide-react";

interface TopNavProps {
  defaultPaperId: string;
}

export function TopNav({ defaultPaperId }: TopNavProps) {
  const pathname = usePathname();
  const [recentPaperId, setRecentPaperId] = useState(defaultPaperId);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("cet4-last-paper");
      if (saved && /^[a-zA-Z0-9_-]+$/.test(saved)) {
        setRecentPaperId(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [pathname]);

  const items = [
    {
      href: "/",
      label: "首页 / 卷库",
      icon: Library,
      active: pathname === "/",
    },
    {
      href: `/practice/${recentPaperId}`,
      label: "刷题台",
      icon: BookOpenCheck,
      active: pathname.startsWith("/practice"),
    },
    {
      href: "/review",
      label: "错题与生词本",
      icon: BookmarkCheck,
      active: pathname.startsWith("/review"),
    },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--paper-border)] bg-[var(--paper-bg)]/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-white shadow-xs">
            C4
          </span>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-[var(--ink)]">
              CET-4 Studio
            </div>
            <div className="hidden text-[11px] text-[var(--ink-muted)] sm:block">
              本地四级刷题与精读台
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2" aria-label="主导航">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  item.active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20"
                    : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
