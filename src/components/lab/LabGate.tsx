"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Loader2,
  ShieldAlert,
} from "lucide-react";

interface LabGateProps {
  enabled: boolean;
  onUnlocked: (expiresAt: string | null) => void;
}

function stripInviteQueryFromUrl() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("invite")) return;
  url.searchParams.delete("invite");
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}

export function LabGate({ enabled, onUnlocked }: LabGateProps) {
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inviteChecking, setInviteChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inviteAttemptedRef = useRef(false);

  const submitCode = async (candidateCode: string, fromInvite = false) => {
    const trimmed = candidateCode.trim();
    if (!trimmed) {
      setErrorMsg("请输入实验区认证码");
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    if (fromInvite) setInviteChecking(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/lab/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
        cache: "no-store",
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        authenticated?: boolean;
        expiresAt?: string | null;
        error?: { code?: string; message?: string };
      } | null;

      if (res.ok && data?.authenticated) {
        stripInviteQueryFromUrl();
        onUnlocked(data.expiresAt ?? null);
        return;
      }

      if (fromInvite && res.status === 401) {
        setErrorMsg("邀请链接中的认证码无效或已过期，请核对后手动输入");
      } else {
        setErrorMsg(
          data?.error?.message ||
            (res.status === 503
              ? "实验区尚未启用（待配置环境变量 COMPOUND_LAB_CODE）"
              : res.status === 429
                ? "尝试过于频繁，请稍后再试"
                : "认证码不正确，请核对后重试")
        );
      }

      if (!fromInvite) {
        inputRef.current?.focus();
      }
    } catch {
      setErrorMsg("网络请求失败，请检查连接后重试");
    } finally {
      setSubmitting(false);
      setInviteChecking(false);
    }
  };

  useEffect(() => {
    if (inviteAttemptedRef.current) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get("invite");
    if (inviteCode === null) return;

    // Always strip ?invite= immediately so neither valid nor invalid codes linger in URL/history
    stripInviteQueryFromUrl();
    inviteAttemptedRef.current = true;

    if (!enabled) return;
    if (!inviteCode.trim()) {
      setErrorMsg("邀请链接缺少有效认证码，请手动输入");
      return;
    }

    void submitCode(inviteCode, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-56px)] w-full max-w-md flex-col justify-center px-4 py-10">
      <section className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--paper-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
              Private Study Lab
            </p>
            <h1 className="text-lg font-bold tracking-tight text-[var(--ink)]">
              实验精学区门禁
            </h1>
          </div>
        </div>

        {!enabled ? (
          <div
            role="status"
            aria-live="polite"
            className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1.5">
                <p className="font-semibold">
                  实验区尚未启用（待配置环境变量{" "}
                  <code
                    translate="no"
                    className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs"
                  >
                    COMPOUND_LAB_CODE
                  </code>
                  ）
                </p>
                <p className="text-xs leading-relaxed opacity-85">
                  为保证安全，未配置认证码前门禁默认关闭且拒绝所有数据读取。请在部署环境 Secrets 中设置该变量后刷新本页。
                </p>
              </div>
            </div>
          </div>
        ) : inviteChecking ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-subtle)] p-4 text-sm text-[var(--ink)]"
          >
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]"
              aria-hidden="true"
            />
            <span>正在校验邀请码并建立安全会话…</span>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitCode(code, false);
            }}
            className="space-y-4"
            noValidate
          >
            <p className="text-sm leading-relaxed text-[var(--ink-muted)]">
              此区域为私人实验精学空间。请输入认证码解锁当前浏览器会话（有效期 30 天）。
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="lab-access-code"
                className="block text-xs font-semibold text-[var(--ink)]"
              >
                实验区认证码
              </label>
              <div className="relative flex items-center">
                <KeyRound
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  ref={inputRef}
                  id="lab-access-code"
                  name="lab-access-code"
                  type={showCode ? "text" : "password"}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  placeholder="输入私人认证码…"
                  disabled={submitting}
                  aria-invalid={Boolean(errorMsg)}
                  aria-describedby={errorMsg ? "lab-gate-error" : undefined}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2.5 pr-12 pl-9 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)] sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  aria-label={showCode ? "隐藏认证码" : "显示认证码"}
                  className="lab-tappable absolute right-0.5 inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  {showCode ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div
                id="lab-gate-error"
                role="alert"
                aria-live="polite"
                className="flex items-start gap-2 rounded-xl border border-[var(--wrong)]/30 bg-[var(--wrong-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--wrong)]"
              >
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="lab-tappable inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>验证中…</span>
                </>
              ) : (
                <span>解锁实验精学舱</span>
              )}
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-[var(--paper-border)] pt-4">
          <Link
            href="/"
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回四级刷题首页</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
