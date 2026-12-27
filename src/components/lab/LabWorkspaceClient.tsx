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
import { getLocalTodayKey } from "@/lib/lab/date";
import type { FsrsRating } from "@/lib/lab/fsrs";
import {
  consumeAndStripWindowInvite,
  extractAndStripInviteFromUrl,
} from "@/lib/lab/invite-url";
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

  // Invite extracted and immediately scrubbed from URL (works on mount AND same-document hashchange)
  const [pendingInvite, setPendingInvite] = useState<{
    code: string | null;
    found: boolean;
    seq: number;
  } | null>(null);
  const inviteSeqRef = useRef(0);
  const authenticatedRef = useRef(authenticated);
  authenticatedRef.current = authenticated;

  // Abort & sequence refs for race-safe data fetching
  const warmupAbortRef = useRef<AbortController | null>(null);
  const warmupSeqRef = useRef(0);
  const readingAbortRef = useRef<AbortController | null>(null);
  const readingSeqRef = useRef(0);
  const cardsAbortRef = useRef<AbortController | null>(null);
  const cardsSeqRef = useRef(0);

  const abortAllInFlight = useCallback(() => {
    warmupSeqRef.current += 1;
    readingSeqRef.current += 1;
    cardsSeqRef.current += 1;
    warmupAbortRef.current?.abort();
    warmupAbortRef.current = null;
    readingAbortRef.current?.abort();
    readingAbortRef.current = null;
    cardsAbortRef.current?.abort();
    cardsAbortRef.current = null;
  }, []);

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
      abortAllInFlight();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [abortAllInFlight]);

  // Top-level mount + hashchange effect: ALWAYS strip #invite= / ?invite= immediately
  // (even when already authenticated or navigated via same-document hash change),
  // sync tab from URL, and read saved CompoundOS URL from localStorage.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const processWindowInvite = () => {
      const invite = consumeAndStripWindowInvite();
      if (invite.found && !authenticatedRef.current) {
        inviteSeqRef.current += 1;
        setPendingInvite({
          code: invite.code,
          found: true,
          seq: inviteSeqRef.current,
        });
      }
    };

    processWindowInvite();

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

    window.addEventListener("hashchange", processWindowInvite);
    return () => {
      window.removeEventListener("hashchange", processWindowInvite);
    };
  }, []);

  const switchTab = useCallback(
    (tab: LabTab) => {
      dismissToast();
      setActiveTab(tab);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        const scrubbed = extractAndStripInviteFromUrl(url.search, url.hash);
        const nextParams = new URLSearchParams(scrubbed.cleanedSearch);
        nextParams.set("tab", tab);
        const nextSearch = `?${nextParams.toString()}`;
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${nextSearch}${scrubbed.cleanedHash}`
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
    abortAllInFlight();
    setAuthenticated(false);
    showToast("实验区会话已失效，请重新输入认证码解锁");
  }, [abortAllInFlight, showToast]);

  const fetchWarmup = useCallback(
    async (opts: { paperId?: string | null; seed?: number }) => {
      warmupAbortRef.current?.abort();
      const controller = new AbortController();
      warmupAbortRef.current = controller;
      const reqId = ++warmupSeqRef.current;

      setWarmupLoading(true);
      try {
        const qs = new URLSearchParams();
        qs.set("date", getLocalTodayKey());
        if (opts.seed) qs.set("seed", String(opts.seed));
        if (opts.paperId) qs.set("paperId", opts.paperId);
        const res = await fetch(`/api/lab/session?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (reqId !== warmupSeqRef.current || controller.signal.aborted) return;
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) {
          showToast("加载今日热身语料失败，请稍后重试");
          return;
        }
        const data = (await res.json()) as {
          items: LabWarmupItem[];
          audioPapers: LabPaperOption[];
        };
        if (reqId !== warmupSeqRef.current || controller.signal.aborted) return;
        setWarmupItems(data.items ?? []);
        setAudioPapers(data.audioPapers ?? []);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        if (reqId === warmupSeqRef.current) {
          showToast("网络异常，未能加载今日热身语料");
        }
      } finally {
        if (reqId === warmupSeqRef.current && !controller.signal.aborted) {
          setWarmupLoading(false);
        }
      }
    },
    [handleUnauthorized, showToast]
  );

  const fetchReading = useCallback(
    async (opts: { paperId?: string; seed?: number }) => {
      readingAbortRef.current?.abort();
      const controller = new AbortController();
      readingAbortRef.current = controller;
      const reqId = ++readingSeqRef.current;

      setReadingLoading(true);
      try {
        const qs = new URLSearchParams();
        qs.set("date", getLocalTodayKey());
        if (opts.seed) qs.set("seed", String(opts.seed));
        if (opts.paperId) qs.set("paperId", opts.paperId);
        const res = await fetch(`/api/lab/reading-sentences?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (reqId !== readingSeqRef.current || controller.signal.aborted) return;
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) {
          showToast("加载阅读长难句失败，请稍后重试");
          return;
        }
        const data = (await res.json()) as {
          selectedPaperId: string;
          items: LabReadingLongSentence[];
          readingPapers: LabPaperOption[];
        };
        if (reqId !== readingSeqRef.current || controller.signal.aborted) return;
        setReadingItems(data.items ?? []);
        setReadingPapers(data.readingPapers ?? []);
        if (data.selectedPaperId) setReadingPaperId(data.selectedPaperId);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        if (reqId === readingSeqRef.current) {
          showToast("网络异常，未能加载阅读长难句");
        }
      } finally {
        if (reqId === readingSeqRef.current && !controller.signal.aborted) {
          setReadingLoading(false);
        }
      }
    },
    [handleUnauthorized, showToast]
  );

  const fetchCards = useCallback(async () => {
    cardsAbortRef.current?.abort();
    const controller = new AbortController();
    cardsAbortRef.current = controller;
    const reqId = ++cardsSeqRef.current;

    setCardsLoading(true);
    try {
      const qs = new URLSearchParams({ date: getLocalTodayKey() });
      const res = await fetch(`/api/lab/cards?${qs.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (reqId !== cardsSeqRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        showToast("加载语境挖句本失败，请稍后重试");
        return;
      }
      const data = (await res.json()) as { items: EnrichedLabCard[] };
      if (reqId !== cardsSeqRef.current || controller.signal.aborted) return;
      setCards(data.items ?? []);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      if (reqId === cardsSeqRef.current) {
        showToast("网络异常，未能加载语境挖句本");
      }
    } finally {
      if (reqId === cardsSeqRef.current && !controller.signal.aborted) {
        setCardsLoading(false);
      }
    }
  }, [handleUnauthorized, showToast]);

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
    abortAllInFlight();
    dismissToast();
    try {
      await fetch("/api/lab/logout", { method: "POST" });
    } catch {
      // Lock client view even if network fails
    } finally {
      setAuthenticated(false);
      setPendingInvite(null);
      setWarmupLoading(false);
      setReadingLoading(false);
      setCardsLoading(false);
      setWarmupItems([]);
      setReadingItems([]);
      setCards([]);
      setCustomBridgeItems([]);
      setBridgeManualKeys(new Set());
      setBridgeCustomized(false);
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
      try {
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
        // Replace any ad-hoc custom: item for the same expression with the real card:<id>
        setCustomBridgeItems((prev) =>
          prev.filter(
            (p) =>
              p.expression.trim().toLowerCase().replace(/\s+/g, " ") !==
              saved.expressionKey
          )
        );
        setBridgeManualKeys((prev) => {
          const next = new Set(
            Array.from(prev).filter(
              (k) => !k.startsWith(`custom:${saved.expressionKey}:`)
            )
          );
          if (next.size < 5) next.add(`card:${saved.id}`);
          return next;
        });
        showToast(`已收藏「${saved.expression}」到真题语境挖句本`);
        return true;
      } catch {
        showToast("网络异常，收藏语境卡失败，请稍后重试");
        return false;
      }
    },
    [handleUnauthorized, showToast]
  );

  const handleRateCard = useCallback(
    async (
      cardId: number,
      rating: FsrsRating
    ): Promise<EnrichedLabCard | null> => {
      try {
        const res = await fetch("/api/lab/cards", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: cardId, rating }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return null;
        }
        const data = (await res.json().catch(() => null)) as {
          item?: EnrichedLabCard | null;
          error?: { message?: string };
        } | null;
        if (!res.ok || !data?.item) {
          showToast(data?.error?.message || "评分保存失败，请稍后重试");
          return null;
        }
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
        return updated;
      } catch {
        showToast("网络异常，评分未能保存，请稍后重试");
        return null;
      }
    },
    [handleUnauthorized, showToast]
  );

  const handleUpdateCard = useCallback(
    async (
      cardId: number,
      patch: { meaning?: string; note?: string }
    ): Promise<boolean> => {
      try {
        const res = await fetch("/api/lab/cards", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: cardId, ...patch }),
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
          showToast(data?.error?.message || "更新语境卡失败，请稍后重试");
          return false;
        }
        const updated = data.item;
        setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        showToast("已更新语境卡内容");
        return true;
      } catch {
        showToast("网络异常，更新语境卡失败");
        return false;
      }
    },
    [handleUnauthorized, showToast]
  );

  const handleDeleteCard = useCallback(
    async (cardId: number): Promise<boolean> => {
      try {
        const res = await fetch(`/api/lab/cards?id=${cardId}`, {
          method: "DELETE",
        });
        if (res.status === 401) {
          handleUnauthorized();
          return false;
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          showToast(data?.error?.message || "删除语境卡失败，请稍后重试");
          return false;
        }
        setCards((prev) => prev.filter((c) => c.id !== cardId));
        setBridgeManualKeys((prev) => {
          const next = new Set(prev);
          next.delete(`card:${cardId}`);
          return next;
        });
        showToast("已删除该语境卡");
        return true;
      } catch {
        showToast("网络异常，删除语境卡失败");
        return false;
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
      const exprKey = item.expression.trim().toLowerCase().replace(/\s+/g, " ");
      // If a saved card already exists for this expression, select card:<id> directly
      // so we never shadow card:<id> with a duplicate custom: key in bridgePool.
      const existingCard =
        cards.find(
          (c) => c.expressionKey === exprKey && c.paperId === item.paperId
        ) ?? cards.find((c) => c.expressionKey === exprKey);

      const targetKey = existingCard
        ? `card:${existingCard.id}`
        : `custom:${exprKey}:${item.paperId}`;

      if (existingCard) {
        setCustomBridgeItems((prev) =>
          prev.filter(
            (p) =>
              p.expression.trim().toLowerCase().replace(/\s+/g, " ") !== exprKey
          )
        );
      } else {
        setCustomBridgeItems((prev) => [
          { ...item, key: targetKey, sourceTag: "待拷问" },
          ...prev.filter((p) => p.key !== targetKey),
        ]);
      }

      const base = bridgeCustomized
        ? new Set(bridgeManualKeys)
        : new Set(effectiveBridgeSelectedKeys);
      if (base.size >= 5 && !base.has(targetKey)) {
        const first = base.values().next().value;
        if (first) base.delete(first);
      }
      base.add(targetKey);
      setBridgeManualKeys(base);

      switchTab("bridge");
      showToast(`已将「${item.expression}」加入 AI 造句拷问队列`);
    },
    [
      cards,
      bridgeCustomized,
      bridgeManualKeys,
      effectiveBridgeSelectedKeys,
      switchTab,
      showToast,
    ]
  );

  const dueCount = useMemo(
    () => cards.filter((c) => c.isDue).length,
    [cards]
  );

  if (!authenticated) {
    return (
      <LabGate
        enabled={enabled}
        initialInvite={pendingInvite}
        onUnlocked={() => {
          setEnabled(true);
          setAuthenticated(true);
          setPendingInvite(null);
        }}
      />
    );
  }

  return (
    <div
      data-lab-root="true"
      className="mx-auto w-full max-w-5xl px-3.5 pt-4 pb-16 sm:px-6 sm:py-8"
    >
      {/* Studio Header: unified warm-paper editorial masthead */}
      <header className="mb-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:mb-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent)]">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h1 className="text-xl font-bold tracking-tight text-[var(--ink)] sm:text-2xl">
                主动式语境精学舱
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                <span>{cards.length} 张卡</span>
                <span aria-hidden="true">·</span>
                <span className={dueCount > 0 ? "font-semibold text-[var(--accent)]" : ""}>
                  {dueCount} 待复习
                </span>
              </span>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-[var(--ink-muted)] sm:text-[13px]">
              真题原声盲听提取、跟读沉淀与长难句主干拆解，一键衔接到 CompoundOS 复利台输出。
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {compoundOsUrl && (
              <a
                href={compoundOsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3.5 text-xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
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
        </div>
      </header>

      {/* Primary Lab Mode Navigation */}
      <nav
        aria-label="实验精学舱模块切换"
        className="mb-4 grid grid-cols-2 gap-2 sm:mb-5 sm:grid-cols-4"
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
              className={`lab-tappable flex min-h-[48px] items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold sm:gap-2 sm:px-3.5 ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20 shadow-xs"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink-muted)] hover:border-[var(--accent)]/35 hover:text-[var(--ink)]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate sm:hidden">{tab.shortLabel}</span>
                <span className="hidden truncate sm:inline">{tab.label}</span>
              </span>
              {tab.badge && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                    active
                      ? "bg-[var(--paper-surface)]/80 text-[var(--accent)]"
                      : "bg-[var(--paper-bg)] text-[var(--ink-muted)]"
                  }`}
                >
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
          onOpenBridge={() => switchTab("bridge")}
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
                className="lab-tappable inline-flex min-h-[44px] shrink-0 items-center rounded-lg bg-white/15 px-3 font-semibold text-white underline"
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
