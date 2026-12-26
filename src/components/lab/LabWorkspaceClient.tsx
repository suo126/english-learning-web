"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookMarked,
  ExternalLink,
  FlaskConical,
  Headphones,
  Lock,
  Share2,
  Split,
  X,
} from "lucide-react";
import type { EnrichedLabCard } from "@/app/api/lab/cards/route";
import type {
  LabPaperOption,
  LabReadingLongSentence,
  LabWarmupItem,
} from "@/lib/lab/content";
import {
  normalizeCompoundOsUrl,
  resolveBridgeSelectedKeys,
} from "@/lib/lab/compoundos";
import type { FsrsRating } from "@/lib/lab/fsrs";
import {
  CompoundOsBridge,
  type BridgePoolItem,
} from "./CompoundOsBridge";
import { LabGate } from "./LabGate";
import { ReadingLongSentenceLab } from "./ReadingLongSentenceLab";
import { SentenceMiningDeck } from "./SentenceMiningDeck";
import { WarmupPod } from "./WarmupPod";

type LabTab = "warmup" | "deck" | "bridge" | "reading";

const COMPOUNDOS_URL_STORAGE_KEY = "cet4-lab:compoundos-url:v1";

interface LabWorkspaceClientProps {
  initialEnabled: boolean;
  initialAuthenticated: boolean;
  initialExpiresAt: string | null;
}

interface ToastState {
  id: number;
  message: string;
  fallbackUrl?: { label: string; href: string };
}

function isLabTab(raw: string | null): raw is LabTab {
  return (
    raw === "warmup" ||
    raw === "deck" ||
    raw === "bridge" ||
    raw === "reading"
  );
}

export function LabWorkspaceClient({
  initialEnabled,
  initialAuthenticated,
}: LabWorkspaceClientProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [loggingOut, setLoggingOut] = useState(false);

  const [activeTab, setActiveTab] = useState<LabTab>("warmup");

  // Warm-up state
  const [warmupItems, setWarmupItems] = useState<LabWarmupItem[]>([]);
  const [audioPapers, setAudioPapers] = useState<LabPaperOption[]>([]);
  const [warmupPaperId, setWarmupPaperId] = useState<string | null>(null);
  const [warmupSeed, setWarmupSeed] = useState(0);
  const [warmupLoading, setWarmupLoading] = useState(false);

  // Reading long-sentence state
  const [readingItems, setReadingItems] = useState<LabReadingLongSentence[]>([]);
  const [readingPapers, setReadingPapers] = useState<LabPaperOption[]>([]);
  const [readingPaperId, setReadingPaperId] = useState<string>("");
  const [readingSeed, setReadingSeed] = useState(0);
  const [readingLoading, setReadingLoading] = useState(false);

  // Deck state
  const [cards, setCards] = useState<EnrichedLabCard[]>([]);
  const [cardsLoading, setCardsLoading] = useState(false);

  // Bridge selection + ad-hoc items pushed from warmup / reading
  const [customBridgeItems, setCustomBridgeItems] = useState<BridgePoolItem[]>(
    []
  );
  const [bridgeManualKeys, setBridgeManualKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [bridgeCustomized, setBridgeCustomized] = useState(false);

  // CompoundOS URL stored only in localStorage
  const [compoundOsUrl, setCompoundOsUrl] = useState("");

  // Accessible toast with auto-dismiss & tab-switch clear
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, fallbackUrl?: { label: string; href: string }) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = Date.now();
      setToast({ id, message, fallbackUrl });
      const durationMs = fallbackUrl ? 5000 : 2600;
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast((prev) => (prev?.id === id ? null : prev));
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Sync tab from URL & read saved CompoundOS URL from localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (isLabTab(tabParam)) {
      setActiveTab(tabParam);
    }
    try {
      const savedUrl = localStorage.getItem(COMPOUNDOS_URL_STORAGE_KEY);
      if (savedUrl) {
        const normalized = normalizeCompoundOsUrl(savedUrl);
        if (normalized) setCompoundOsUrl(normalized);
      }
    } catch {
      // ignore localStorage access errors
    }
  }, []);

  const switchTab = useCallback(
    (tab: LabTab) => {
      dismissToast();
      setActiveTab(tab);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", tab);
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`
        );
      }
    },
    [dismissToast]
  );

  const saveCompoundOsUrl = useCallback((raw: string) => {
    const normalized = raw ? normalizeCompoundOsUrl(raw) ?? "" : "";
    setCompoundOsUrl(normalized);
    try {
      if (normalized) {
        localStorage.setItem(COMPOUNDOS_URL_STORAGE_KEY, normalized);
      } else {
        localStorage.removeItem(COMPOUNDOS_URL_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleUnauthorized = useCallback(() => {
    setAuthenticated(false);
    showToast("实验区会话已失效，请重新输入认证码解锁");
  }, [showToast]);

  const fetchWarmup = useCallback(
    async (opts: { paperId?: string | null; seed?: number }) => {
      setWarmupLoading(true);
      try {
        const qs = new URLSearchParams();
        if (opts.seed) qs.set("seed", String(opts.seed));
        if (opts.paperId) qs.set("paperId", opts.paperId);
        const res = await fetch(`/api/lab/session?${qs.toString()}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          items: LabWarmupItem[];
          audioPapers: LabPaperOption[];
        };
        setWarmupItems(data.items ?? []);
        setAudioPapers(data.audioPapers ?? []);
      } finally {
        setWarmupLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const fetchReading = useCallback(
    async (opts: { paperId?: string; seed?: number }) => {
      setReadingLoading(true);
      try {
        const qs = new URLSearchParams();
        if (opts.seed) qs.set("seed", String(opts.seed));
        if (opts.paperId) qs.set("paperId", opts.paperId);
        const res = await fetch(`/api/lab/reading-sentences?${qs.toString()}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          selectedPaperId: string;
          items: LabReadingLongSentence[];
          readingPapers: LabPaperOption[];
        };
        setReadingItems(data.items ?? []);
        setReadingPapers(data.readingPapers ?? []);
        if (data.selectedPaperId) setReadingPaperId(data.selectedPaperId);
      } finally {
        setReadingLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const fetchCards = useCallback(async () => {
    setCardsLoading(true);
    try {
      const res = await fetch("/api/lab/cards", { cache: "no-store" });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { items: EnrichedLabCard[] };
      setCards(data.items ?? []);
    } finally {
      setCardsLoading(false);
    }
  }, [handleUnauthorized]);

  // Load authenticated data once unlocked
  useEffect(() => {
    if (!authenticated) return;
    void Promise.all([
      fetchWarmup({ paperId: warmupPaperId, seed: warmupSeed }),
      fetchCards(),
      fetchReading({ paperId: readingPaperId || undefined, seed: readingSeed }),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    dismissToast();
    try {
      await fetch("/api/lab/logout", { method: "POST" });
      setAuthenticated(false);
      setWarmupItems([]);
      setReadingItems([]);
      setCards([]);
      setCustomBridgeItems([]);
      setBridgeManualKeys(new Set());
      setBridgeCustomized(false);
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSaveCard = useCallback(
    async (payload: {
      expression: string;
      meaning: string;
      phonetic?: string;
      sentenceEn: string;
      sentenceZh: string;
      sourceKind: "listening" | "reading";
      paperId: string;
      paperTitle: string;
      unitId: string;
      sentenceId: string;
      startMs?: number | null;
      endMs?: number | null;
      note: string;
    }): Promise<boolean> => {
      const res = await fetch("/api/lab/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return false;
      }
      const data = (await res.json().catch(() => null)) as {
        item?: EnrichedLabCard | null;
        error?: { message?: string };
      } | null;
      if (!res.ok || !data?.item) {
        showToast(data?.error?.message || "收藏语境卡失败，请稍后重试");
        return false;
      }
      const saved = data.item;
      setCards((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
      setBridgeManualKeys((prev) => {
        const next = new Set(prev);
        if (next.size < 5) next.add(`card:${saved.id}`);
        return next;
      });
      showToast(`已收藏「${saved.expression}」到真题语境挖句本`);
      return true;
    },
    [handleUnauthorized, showToast]
  );

  const handleRateCard = useCallback(
    async (cardId: number, rating: FsrsRating) => {
      const res = await fetch("/api/lab/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cardId, rating }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        item?: EnrichedLabCard | null;
      } | null;
      if (res.ok && data?.item) {
        const updated = data.item;
        setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        const ratingName =
          rating === "again"
            ? "忘了（立即重练）"
            : rating === "hard"
              ? "模糊"
              : rating === "good"
                ? "记住"
                : "太熟";
        showToast(
          `已评分：${ratingName} · 稳定度 ${updated.stability.toFixed(1)} 天`
        );
      }
    },
    [handleUnauthorized, showToast]
  );

  const handleUpdateCard = useCallback(
    async (cardId: number, patch: { meaning?: string; note?: string }) => {
      const res = await fetch("/api/lab/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cardId, ...patch }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        item?: EnrichedLabCard | null;
      } | null;
      if (res.ok && data?.item) {
        const updated = data.item;
        setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        showToast("已更新语境卡内容");
      }
    },
    [handleUnauthorized, showToast]
  );

  const handleDeleteCard = useCallback(
    async (cardId: number) => {
      const res = await fetch(`/api/lab/cards?id=${cardId}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (res.ok) {
        setCards((prev) => prev.filter((c) => c.id !== cardId));
        setBridgeManualKeys((prev) => {
          const next = new Set(prev);
          next.delete(`card:${cardId}`);
          return next;
        });
        showToast("已删除该语境卡");
      }
    },
    [handleUnauthorized, showToast]
  );

  const savedCardKeys = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      set.add(`${c.expressionKey}::${c.paperId}::${c.sentenceId}`);
    }
    return set;
  }, [cards]);

  const bridgePool = useMemo<BridgePoolItem[]>(() => {
    const out: BridgePoolItem[] = [];
    const seenExpr = new Set<string>();

    for (const item of customBridgeItems) {
      const exprKey = item.expression.toLowerCase();
      if (seenExpr.has(exprKey)) continue;
      seenExpr.add(exprKey);
      out.push(item);
    }

    for (const card of cards) {
      const exprKey = card.expressionKey;
      if (seenExpr.has(exprKey)) continue;
      seenExpr.add(exprKey);
      out.push({
        key: `card:${card.id}`,
        expression: card.expression,
        meaning: card.meaning,
        sentenceEn: card.sentenceEn,
        paperId: card.paperId,
        note: card.note,
        sourceTag: card.sourceKind === "reading" ? "阅读卡" : "听力卡",
      });
    }

    for (const w of warmupItems) {
      const exprKey = w.targetWord.toLowerCase();
      if (seenExpr.has(exprKey)) continue;
      seenExpr.add(exprKey);
      out.push({
        key: `warmup:${w.id}`,
        expression: w.targetWord,
        meaning: w.targetMeaning,
        sentenceEn: w.en,
        paperId: w.paperId,
        sourceTag: "今日热身",
      });
    }

    return out;
  }, [customBridgeItems, cards, warmupItems]);

  const effectiveBridgeSelectedKeys = useMemo(() => {
    const resolved = resolveBridgeSelectedKeys({
      poolKeys: bridgePool.map((item) => item.key),
      manualKeys: bridgeManualKeys,
      customized: bridgeCustomized,
      minDefault: 3,
      maxLimit: 5,
    });
    return new Set(resolved);
  }, [bridgePool, bridgeManualKeys, bridgeCustomized]);

  const handleToggleBridgeKey = useCallback(
    (key: string) => {
      // Seed from effective auto-filled selection on first manual edit so toggling behaves naturally
      const base = bridgeCustomized
        ? new Set(bridgeManualKeys)
        : new Set(effectiveBridgeSelectedKeys);

      if (base.has(key)) {
        base.delete(key);
      } else {
        if (base.size >= 5) {
          showToast("每次 AI 造句拷问建议控制在 3–5 个词，先取消一个再选");
          return;
        }
        base.add(key);
      }
      setBridgeCustomized(true);
      setBridgeManualKeys(base);
    },
    [bridgeCustomized, bridgeManualKeys, effectiveBridgeSelectedKeys, showToast]
  );

  const handleResetBridgeAuto = useCallback(() => {
    setBridgeCustomized(false);
    setBridgeManualKeys(new Set(cards.slice(0, 5).map((c) => `card:${c.id}`)));
    showToast("已恢复优先语境卡 + 自动补足至 3 词");
  }, [cards, showToast]);

  const handleSendToBridge = useCallback(
    (item: {
      expression: string;
      meaning: string;
      sentenceEn: string;
      paperId: string;
      note?: string;
    }) => {
      const key = `custom:${item.expression.toLowerCase()}:${item.paperId}`;
      setCustomBridgeItems((prev) => [
        { ...item, key, sourceTag: "待拷问" },
        ...prev.filter((p) => p.key !== key),
      ]);
      setBridgeManualKeys((prev) => {
        const next = new Set(prev);
        if (next.size >= 5 && !next.has(key)) {
          const first = next.values().next().value;
          if (first) next.delete(first);
        }
        next.add(key);
        return next;
      });
      switchTab("bridge");
      showToast(`已将「${item.expression}」加入 AI 造句拷问队列`);
    },
    [switchTab, showToast]
  );

  const dueCount = useMemo(
    () => cards.filter((c) => c.isDue).length,
    [cards]
  );

  if (!authenticated) {
    return (
      <LabGate
        enabled={enabled}
        onUnlocked={() => {
          setEnabled(true);
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div
      data-lab-root="true"
      className="mx-auto w-full max-w-5xl px-3.5 pt-5 pb-16 sm:px-6 sm:py-8"
    >
      {/* Studio Header */}
      <header className="mb-5 flex flex-col gap-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
              <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>实验测试区 · 个人定制</span>
            </span>
            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
              已存 {cards.length} 张语境卡 · 到期 {dueCount}
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)] sm:text-2xl">
            主动式语境精学舱
          </h1>
          <p className="text-xs text-[var(--ink-muted)]">
            告别孤立背词：从真题原声和阅读长句里盲听提取、跟读沉淀，再无缝送往 CompoundOS 复利台输出。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {compoundOsUrl && (
            <a
              href={compoundOsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3.5 text-xs font-semibold text-[var(--accent)]"
            >
              <span>返回 CompoundOS</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 text-xs font-semibold text-[var(--ink-muted)] hover:border-[var(--wrong)]/40 hover:text-[var(--wrong)] disabled:opacity-60"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{loggingOut ? "锁定中…" : "退出锁定"}</span>
          </button>
        </div>
      </header>

      {/* Primary Lab Mode Navigation */}
      <nav
        aria-label="实验精学舱模块切换"
        className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {(
          [
            {
              id: "warmup",
              label: "今日 2 分钟热身",
              shortLabel: "2分钟热身",
              icon: Headphones,
              badge: warmupItems.length > 0 ? `${warmupItems.length} 句` : undefined,
            },
            {
              id: "deck",
              label: "语境挖句本",
              shortLabel: "挖句本",
              icon: BookMarked,
              badge: dueCount > 0 ? `${dueCount} 到期` : `${cards.length}`,
            },
            {
              id: "bridge",
              label: "CompoundOS 桥接",
              shortLabel: "复利桥接",
              icon: Share2,
              badge: "AI 拷问",
            },
            {
              id: "reading",
              label: "阅读长难句快拆",
              shortLabel: "长难句拆",
              icon: Split,
              badge: "38 卷",
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => switchTab(tab.id)}
              className={`lab-tappable flex min-h-[48px] items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold sm:gap-2 sm:px-3 ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden truncate sm:inline">{tab.label}</span>
              </span>
              {tab.badge && (
                <span className="shrink-0 rounded-full bg-[var(--paper-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Workspace Panel */}
      {activeTab === "warmup" && (
        <WarmupPod
          items={warmupItems}
          audioPapers={audioPapers}
          selectedPaperId={warmupPaperId}
          loading={warmupLoading}
          savedCardKeys={savedCardKeys}
          onSelectPaper={(pid) => {
            setWarmupPaperId(pid);
            setWarmupSeed(0);
            void fetchWarmup({ paperId: pid, seed: 0 });
          }}
          onRefreshBatch={() => {
            const nextSeed = warmupSeed + 1;
            setWarmupSeed(nextSeed);
            void fetchWarmup({ paperId: warmupPaperId, seed: nextSeed });
          }}
          onSaveCard={handleSaveCard}
          onOpenDeck={() => switchTab("deck")}
          onSendToBridge={handleSendToBridge}
        />
      )}

      {activeTab === "deck" && (
        <SentenceMiningDeck
          cards={cards}
          loading={cardsLoading}
          bridgeSelectedKeys={effectiveBridgeSelectedKeys}
          onRateCard={handleRateCard}
          onUpdateCard={handleUpdateCard}
          onDeleteCard={handleDeleteCard}
          onToggleBridgePick={(card) => handleToggleBridgeKey(`card:${card.id}`)}
        />
      )}

      {activeTab === "bridge" && (
        <CompoundOsBridge
          cards={cards}
          poolItems={bridgePool}
          selectedKeys={effectiveBridgeSelectedKeys}
          isCustomizedSelection={bridgeCustomized}
          onToggleKey={handleToggleBridgeKey}
          onResetAutoSelection={handleResetBridgeAuto}
          compoundOsUrl={compoundOsUrl}
          onSaveCompoundOsUrl={saveCompoundOsUrl}
          onNotify={showToast}
        />
      )}

      {activeTab === "reading" && (
        <ReadingLongSentenceLab
          items={readingItems}
          readingPapers={readingPapers}
          selectedPaperId={readingPaperId}
          loading={readingLoading}
          savedCardKeys={savedCardKeys}
          onSelectPaper={(pid) => {
            setReadingPaperId(pid);
            setReadingSeed(0);
            void fetchReading({ paperId: pid, seed: 0 });
          }}
          onRefreshBatch={() => {
            const nextSeed = readingSeed + 1;
            setReadingSeed(nextSeed);
            void fetchReading({ paperId: undefined, seed: nextSeed });
          }}
          onSaveCard={handleSaveCard}
          onSendToBridge={handleSendToBridge}
          onOpenDeck={() => switchTab("deck")}
        />
      )}

      {/* Polite aria-live Toast Banner: top-safe on mobile (never blocks bottom FSRS buttons), bottom-right on desktop */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-3 top-[calc(62px+env(safe-area-inset-top,0px))] z-50 flex justify-center sm:inset-x-auto sm:top-auto sm:right-4 sm:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]"
      >
        {toast && (
          <div
            data-lab-toast="true"
            className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border border-[var(--paper-border)] bg-[var(--ink)] px-3.5 py-2.5 text-xs font-medium text-white shadow-lg"
          >
            <span className="min-w-0 leading-snug">{toast.message}</span>
            {toast.fallbackUrl && (
              <a
                href={toast.fallbackUrl.href}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold text-white underline"
              >
                {toast.fallbackUrl.label}
              </a>
            )}
            <button
              type="button"
              onClick={dismissToast}
              aria-label="关闭提示"
              className="lab-tappable -my-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/75 hover:bg-white/15 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
