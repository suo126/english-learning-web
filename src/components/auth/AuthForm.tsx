"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, Lock, Mail, User } from "lucide-react";

type AuthMode = "login" | "register";

function resolveSafeReturnTo(raw: string | null): string {
  if (!raw) return "/";
  if (raw.includes("\\") || /[\r\n\t]/.test(raw)) return "/";
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  return "/";
}

function resolveAuthErrorMessage(
  rawMessage: string | undefined,
  mode: AuthMode
): string {
  const fallback =
    mode === "register"
      ? "注册失败，请检查输入后重试"
      : "登录失败，请检查邮箱和密码";
  const trimmed = rawMessage?.trim();
  if (trimmed && /[\u4e00-\u9fff]/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMode: AuthMode =
    searchParams.get("mode") === "register" ? "register" : "login";
  const safeReturnTo = resolveSafeReturnTo(searchParams.get("returnTo"));

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTabChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setConfirmPassword("");
    setError(null);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("请输入邮箱地址");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setError("请输入有效的邮箱地址");
      return;
    }
    if (!password) {
      setError("请输入密码");
      return;
    }
    if (
      mode === "register" &&
      (password.length < 8 || password.length > 72 || password.trim().length === 0)
    ) {
      setError("密码长度需为 8-72 个字符，且不能全为空白");
      return;
    }
    if (mode === "register" && password !== confirmPassword) {
      setError("两次输入的密码不一致，请核对后再提交");
      return;
    }

    setSubmitting(true);
    let succeeded = false;
    try {
      const endpoint =
        mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        mode === "register"
          ? {
              email: trimmedEmail,
              password,
              ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
            }
          : {
              email: trimmedEmail,
              password,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;

      if (!res.ok) {
        setError(resolveAuthErrorMessage(data?.error?.message, mode));
        return;
      }

      succeeded = true;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("cet4-auth-changed"));
      }
      router.replace(safeReturnTo);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      if (!succeeded) {
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
      <div className="mb-6 text-center">
        <h1 className="text-xl font-bold text-[var(--ink)]">
          {mode === "login" ? "登录 CET-4 Studio" : "注册并同步当前游客记录"}
        </h1>
        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
          邮箱只用于登录，本站不发邮件、不做邮箱验证（无找回密码，请妥善记住密码）。
        </p>
      </div>

      <div
        className="mb-6 grid grid-cols-2 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)] p-1"
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => handleTabChange("login")}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-lg py-2 text-sm font-medium transition-colors ${
            mode === "login"
              ? "bg-[var(--paper-surface)] text-[var(--ink)] shadow-xs"
              : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
          }`}
        >
          登录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          onClick={() => handleTabChange("register")}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-lg py-2 text-sm font-medium transition-colors ${
            mode === "register"
              ? "bg-[var(--paper-surface)] text-[var(--ink)] shadow-xs"
              : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
          }`}
        >
          注册
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.requestSubmit();
          }
        }}
        noValidate
        className="space-y-4"
      >
        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
          >
            邮箱
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              id="auth-email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
              className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2.5 pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        {mode === "register" && (
          <div>
            <label
              htmlFor="auth-display-name"
              className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
            >
              昵称（选填）
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                id="auth-display-name"
                type="text"
                autoComplete="nickname"
                maxLength={50}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="例如：四级冲刺生"
                className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2.5 pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
          >
            密码{mode === "register" ? "（8-72 位）" : ""}
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder={mode === "register" ? "至少 8 个字符" : "输入密码"}
              className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2.5 pl-9 pr-12 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
              aria-pressed={showPassword}
              className="absolute right-0.5 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {mode === "register" && (
          <div>
            <label
              htmlFor="auth-confirm-password"
              className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
            >
              确认密码
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                id="auth-confirm-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="再次输入密码"
                className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2.5 pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--wrong)]/30 bg-[var(--wrong-soft)] px-3 py-2 text-xs text-[var(--wrong)]"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{mode === "login" ? "登录" : "注册账号"}</span>
        </button>
      </form>

      <p className="mt-4 text-center text-[11px] leading-relaxed text-[var(--ink-muted)]">
        当前游客状态下产生的答题记录、错题与生词本，将在登录或注册后自动合并到你的账号中。
      </p>
      <div className="mt-3 text-center">
        <Link
          href={safeReturnTo}
          className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-[var(--ink-muted)] underline decoration-dotted underline-offset-4 hover:text-[var(--accent)]"
        >
          暂不登录，返回继续刷题
        </Link>
      </div>
    </div>
  );
}
