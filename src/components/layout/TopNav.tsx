"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpenCheck,
  BookmarkCheck,
  Library,
  LogIn,
  LogOut,
  UserCircle2,
} from "lucide-react";
import {
  buildResumeHref,
  readLastPracticePosition,
} from "@/lib/practice/last-position";

interface TopNavProps {
  defaultPaperId: string;
}

interface AuthUser {
  id: string;
  kind: "account";
  email: string | null;
  displayName: string | null;
}

export function TopNav({ defaultPaperId }: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [resumeHref, setResumeHref] = useState(
    `/practice/${defaultPaperId}`
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const position = readLastPracticePosition();
    if (position?.paperId && /^[a-zA-Z0-9_-]+$/.test(position.paperId)) {
      setResumeHref(buildResumeHref(position.paperId, position));
    } else {
      setResumeHref(`/practice/${defaultPaperId}`);
    }
  }, [pathname, defaultPaperId]);

  const loadAuthUser = useCallback(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: AuthUser | null } | null) => {
        if (!alive) return;
        setAuthUser(data?.user ?? null);
        setAuthLoaded(true);
      })
      .catch(() => {
        if (alive) setAuthLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const cancel = loadAuthUser();
    return cancel;
  }, [loadAuthUser, pathname]);

  useEffect(() => {
    const onAuthChanged = () => {
      loadAuthUser();
    };
    window.addEventListener("cet4-auth-changed", onAuthChanged);
    return () => window.removeEventListener("cet4-auth-changed", onAuthChanged);
  }, [loadAuthUser]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setAuthUser(null);
      window.dispatchEvent(new Event("cet4-auth-changed"));
      router.refresh();
    } catch {
      // ignore logout error
    } finally {
      setLoggingOut(false);
    }
  };

  const items = [
    {
      href: "/",
      label: "首页 / 卷库",
      shortLabel: "卷库",
      icon: Library,
      active: pathname === "/",
    },
    {
      href: resumeHref,
      label: "刷题台",
      shortLabel: "刷题",
      icon: BookOpenCheck,
      active: pathname.startsWith("/practice"),
    },
    {
      href: "/review",
      label: "错题与生词本",
      shortLabel: "错题本",
      icon: BookmarkCheck,
      active: pathname.startsWith("/review"),
    },
  ];

  const userLabel =
    authUser?.displayName?.trim() || authUser?.email?.split("@")[0] || "已登录";

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--paper-border)] bg-[var(--paper-bg)]/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 group">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-white shadow-xs">
            C4
          </span>
          <div className="leading-tight whitespace-nowrap">
            <div className="text-sm font-semibold tracking-tight text-[var(--ink)]">
              CET-4 Studio
            </div>
            <div className="hidden text-[11px] text-[var(--ink-muted)] sm:block">
              四级真题刷题与精读台
            </div>
          </div>
        </Link>

        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <nav
            className="flex shrink-0 items-center gap-1 sm:gap-2"
            aria-label="主导航"
          >
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors sm:gap-1.5 sm:px-3 sm:text-sm ${
                    item.active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20"
                      : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center border-l border-[var(--paper-border)] pl-2 sm:pl-3">
            {!authLoaded ? (
              <Link
                href="/login"
                className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)]/50 hover:text-[var(--ink)]"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">登录 / 注册</span>
                <span className="sm:hidden">登录</span>
              </Link>
            ) : authUser ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span
                  className="flex max-w-[110px] items-center gap-1 truncate text-xs font-medium text-[var(--ink)] sm:max-w-[150px]"
                  title={authUser.email ?? userLabel}
                >
                  <UserCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate">{userLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2 py-1 text-xs font-medium text-[var(--ink-muted)] transition hover:border-[var(--wrong)]/40 hover:text-[var(--wrong)] disabled:opacity-60"
                >
                  <LogOut className="h-3 w-3 shrink-0" />
                  <span>退出</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className={`flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  pathname === "/login"
                    ? "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
                }`}
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">登录 / 注册</span>
                <span className="sm:hidden">登录</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
