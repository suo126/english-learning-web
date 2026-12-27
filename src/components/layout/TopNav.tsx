"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpenCheck,
  BookmarkCheck,
  Crosshair,
  FlaskConical,
  Library,
  LogIn,
  LogOut,
  UserCircle2,
} from "lucide-react";
import {
  buildResumeHref,
  clearLastPracticePosition,
  readLastPracticePosition,
} from "@/lib/practice/last-position";
import { AppearancePopover } from "./AppearancePopover";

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
  const [loginHref, setLoginHref] = useState("/login");
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const position = readLastPracticePosition();
    if (position?.paperId && /^[a-zA-Z0-9_-]+$/.test(position.paperId)) {
      setResumeHref(buildResumeHref(position.paperId, position));
    } else {
      setResumeHref(`/practice/${defaultPaperId}`);
    }
    if (pathname && pathname !== "/login") {
      const search = typeof window !== "undefined" ? window.location.search : "";
      const target = `${pathname}${search}`;
      setLoginHref(
        target && target !== "/"
          ? `/login?returnTo=${encodeURIComponent(target)}`
          : "/login"
      );
    } else {
      setLoginHref("/login");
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

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(e.target as Node)
      ) {
        setMobileMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) {
        return;
      }
      clearLastPracticePosition();
      setResumeHref(`/practice/${defaultPaperId}`);
      setAuthUser(null);
      setMobileMenuOpen(false);
      window.dispatchEvent(new Event("cet4-auth-changed"));
      router.refresh();
    } catch {
      // keep current auth state intact when logout request fails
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
      href: "/drill",
      label: "专项突破",
      shortLabel: "专项",
      icon: Crosshair,
      active: pathname.startsWith("/drill"),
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
      shortLabel: "复盘",
      icon: BookmarkCheck,
      active: pathname.startsWith("/review"),
    },
  ];

  const userLabel =
    authUser?.displayName?.trim() || authUser?.email?.split("@")[0] || "已登录";
  const inLab = pathname.startsWith("/lab");

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--paper-border)] bg-[var(--paper-bg)]/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-1 px-2 sm:gap-2 sm:px-6">
        <Link
          href="/"
          aria-label="CET-4 Studio 首页"
          className="lab-tappable group flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg sm:min-h-0 sm:min-w-0 sm:justify-start sm:gap-2"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-white shadow-xs">
            C4
          </span>
          <div className="hidden leading-tight whitespace-nowrap sm:block">
            <div className="text-sm font-semibold tracking-tight text-[var(--ink)]">
              CET-4 Studio
            </div>
            <div className="text-[11px] text-[var(--ink-muted)]">
              四级真题刷题与精读台
            </div>
          </div>
        </Link>

        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <nav
            className="flex shrink-0 items-center gap-0.5 sm:gap-1.5"
            aria-label="主导航"
          >
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  className={`lab-tappable flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium sm:min-h-0 sm:min-w-0 sm:justify-start sm:gap-1.5 sm:px-3 sm:text-sm ${
                    item.active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20"
                      : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="hidden h-4 w-4 shrink-0 sm:inline-block" aria-hidden="true" />
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
            {inLab && (
              <span
                aria-current="page"
                className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/25 lg:inline-flex"
              >
                <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>实验精学舱</span>
              </span>
            )}
          </nav>

          <div
            ref={mobileMenuRef}
            className="relative flex shrink-0 items-center gap-1 border-l border-[var(--paper-border)] pl-1.5 sm:gap-2 sm:pl-3"
          >
            <AppearancePopover />
            {!authLoaded ? (
              <div
                aria-hidden="true"
                className="h-11 w-12 animate-pulse rounded-lg bg-[var(--paper-subtle)] sm:h-7 sm:w-20"
              />
            ) : authUser ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((open) => !open)}
                  aria-expanded={mobileMenuOpen}
                  aria-haspopup="menu"
                  aria-label={`账号菜单：${userLabel}`}
                  className="lab-tappable inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:border-[var(--accent)]/50 hover:text-[var(--ink)] sm:hidden"
                >
                  <UserCircle2 className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
                </button>
                {mobileMenuOpen && (
                  <div
                    role="menu"
                    className="origin-top-right absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-2 shadow-xl"
                  >
                    <div className="px-2 py-1.5">
                      <div
                        className="truncate text-xs font-semibold text-[var(--ink)]"
                        title={userLabel}
                      >
                        {userLabel}
                      </div>
                      {authUser.email && (
                        <div className="mt-0.5 truncate text-[10px] text-[var(--ink-muted)]">
                          {authUser.email}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      disabled={loggingOut}
                      className="lab-tappable mt-1 flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--wrong-soft)] hover:text-[var(--wrong)] disabled:opacity-60"
                    >
                      <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{loggingOut ? "退出中…" : "退出登录"}</span>
                    </button>
                  </div>
                )}
                <div className="hidden items-center gap-2 sm:flex">
                  <span
                    className="flex max-w-[150px] items-center gap-1 truncate text-xs font-medium text-[var(--ink)]"
                    title={authUser.email ?? userLabel}
                  >
                    <UserCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    <span className="truncate">{userLabel}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={loggingOut}
                    className="lab-tappable flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:border-[var(--wrong)]/40 hover:text-[var(--wrong)] disabled:opacity-60"
                  >
                    <LogOut className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>退出</span>
                  </button>
                </div>
              </>
            ) : (
              <Link
                href={loginHref}
                className={`lab-tappable flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium sm:min-h-0 sm:px-2.5 ${
                  pathname === "/login"
                    ? "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
                }`}
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
