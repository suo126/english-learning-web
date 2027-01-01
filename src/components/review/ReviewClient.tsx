"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpDown,
  BarChart3,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Keyboard,
  Layers,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { VocabEntryRow, WrongQuestionRow } from "@/lib/db/schema";
import type { StudyStatsSummary } from "@/lib/scoring/stats";
import {
  READING_ERROR_TAGS,
  parseErrorTags,
} from "@/lib/knowledge/reading-error-tags";
import {
  injectOneLineReasonsIntoMarkdown,
  readWrongReason,
} from "@/lib/practice/wrong-reason";
import { isVocabDue } from "@/lib/vocab/sm2";
import { WrongReasonPicker } from "@/components/practice/WrongReasonPicker";
import { StatsDashboard } from "./StatsDashboard";
import { VocabStudyPanel, type VocabStudyMode } from "./VocabStudyPanel";
import { WrongStudyPanel } from "./WrongStudyPanel";

interface ReviewClientProps {
  userId?: string | null;
  initialWrongs: WrongQuestionRow[];
  initialVocab: VocabEntryRow[];
  initialStats: StudyStatsSummary;
}

export function ReviewClient({
  userId = null,
  initialWrongs,
  initialVocab,
  initialStats,
}: ReviewClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const filterParam = searchParams.get("filter");
  const autostartParam = searchParams.get("autostart");
  const initialTab: "wrong" | "vocab" | "stats" =
    tabParam === "vocab" ? "vocab" : tabParam === "stats" ? "stats" : "wrong";
  const initialWrongFilter: "all" | "unresolved" | "resolved" =
    filterParam === "unresolved"
      ? "unresolved"
      : filterParam === "resolved"
        ? "resolved"
        : "all";
  const initialStudyMode: VocabStudyMode | null =
    initialTab === "vocab" && initialVocab.length > 0
      ? autostartParam === "dictation"
        ? "dictation"
        : autostartParam === "flashcard"
          ? "flashcard"
          : null
      : null;
  const initialWrongSrsOpen =
    initialTab === "wrong" &&
    autostartParam === "wrong-srs" &&
    initialWrongs.some((w) => w.status === "unresolved");

  const [tab, setTab] = useState<"wrong" | "vocab" | "stats">(initialTab);
  const [confirmDeleteWrongId, setConfirmDeleteWrongId] = useState<number | null>(
    null
  );

  useEffect(() => {
    const nextTab: "wrong" | "vocab" | "stats" =
      tabParam === "vocab" ? "vocab" : tabParam === "stats" ? "stats" : "wrong";
    setTab(nextTab);
  }, [tabParam]);

  const handleTabChange = useCallback(
    (nextTab: "wrong" | "vocab" | "stats") => {
      setTab(nextTab);
      const params = new URLSearchParams(searchParams.toString());
      if (nextTab === "wrong") {
        params.delete("tab");
      } else {
        params.set("tab", nextTab);
      }
      params.delete("autostart");
      const query = params.toString();
      router.replace(query ? `/review?${query}` : "/review", { scroll: false });
    },
    [router, searchParams]
  );
  const [wrongSrsOpen, setWrongSrsOpen] = useState(initialWrongSrsOpen);
  const [wrongs, setWrongs] = useState<WrongQuestionRow[]>(initialWrongs);
  const [vocabs, setVocabs] = useState<VocabEntryRow[]>(initialVocab);

  // Filters & Pagination
  const [wrongFilter, setWrongFilter] = useState<"all" | "unresolved" | "resolved">(
    initialWrongFilter
  );
  const [wrongPaperFilter, setWrongPaperFilter] = useState<string>("all");
  const [wrongErrorTagFilter, setWrongErrorTagFilter] = useState<string>("all");
  const [taggingWrongId, setTaggingWrongId] = useState<number | null>(null);
  const [wrongSearch, setWrongSearch] = useState("");
  const [wrongVisibleLimit, setWrongVisibleLimit] = useState(20);
  const [cleaningUnanswered, setCleaningUnanswered] = useState(false);
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);

  const [vocabFilter, setVocabFilter] = useState<"all" | "learning" | "mastered">(
    "all"
  );
  const [vocabSort, setVocabSort] = useState<"recent" | "alpha" | "due">(
    "recent"
  );
  const [vocabSearch, setVocabSearch] = useState("");
  const [vocabVisibleLimit, setVocabVisibleLimit] = useState(20);
  const [studyMode, setStudyMode] = useState<VocabStudyMode | null>(
    initialStudyMode
  );
  const [maskMeanings, setMaskMeanings] = useState(false);
  const [revealedVocabIds, setRevealedVocabIds] = useState<Record<number, boolean>>(
    {}
  );
  const [expandedMeaningIds, setExpandedMeaningIds] = useState<
    Record<number, boolean>
  >({});

  // Toast & 5-second undo delete state
  const [toast, setToast] = useState<{
    kind: "error" | "info";
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    item: VocabEntryRow;
    index: number;
  } | null>(null);
  const pendingDeleteRef = useRef<{
    item: VocabEntryRow;
    index: number;
    timer: number;
  } | null>(null);

  // Inline note drafts
  const [wrongNotes, setWrongNotes] = useState<Record<number, string>>(() =>
    Object.fromEntries(initialWrongs.map((w) => [w.id, w.note]))
  );
  const [savedNoticeId, setSavedNoticeId] = useState<number | null>(null);

  useEffect(() => {
    setWrongs(initialWrongs);
    setWrongNotes(Object.fromEntries(initialWrongs.map((w) => [w.id, w.note])));
  }, [initialWrongs]);

  useEffect(() => {
    setVocabs(initialVocab);
  }, [initialVocab]);

  const showToast = useCallback(
    (next: { kind: "error" | "info"; message: string }) => {
      setToast(next);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 4000);
    },
    []
  );

  // Quick manual add vocab (collapsible so mobile vocab list starts cleanly)
  const [showAddVocabForm, setShowAddVocabForm] = useState(false);
  const [newWord, setNewWord] = useState("");
  const [newMeaning, setNewMeaning] = useState("");
  const [newContext, setNewContext] = useState("");
  const [addingVocab, setAddingVocab] = useState(false);

  const speakWord = (word: string) => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = "en-US";
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    }
  };

  const handleSaveWrongNote = async (id: number) => {
    const note = wrongNotes[id] ?? "";
    try {
      const res = await fetch("/api/review/wrong", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, note }),
      });
      if (res.ok) {
        const json = (await res.json()) as { item: WrongQuestionRow | null };
        if (json.item) {
          setWrongs((prev) => prev.map((w) => (w.id === id ? json.item! : w)));
          setSavedNoticeId(id);
          setTimeout(() => setSavedNoticeId(null), 1600);
        }
      } else {
        showToast({ kind: "error", message: "保存笔记失败，请稍后重试" });
      }
    } catch {
      showToast({ kind: "error", message: "网络异常，笔记未能保存" });
    }
  };

  const handleToggleWrongStatus = async (item: WrongQuestionRow) => {
    const nextStatus =
      item.status === "resolved" ? "unresolved" : "resolved";
    try {
      const res = await fetch("/api/review/wrong", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: nextStatus }),
      });
      if (res.ok) {
        const json = (await res.json()) as { item: WrongQuestionRow | null };
        if (json.item) {
          setWrongs((prev) =>
            prev.map((w) => (w.id === item.id ? json.item! : w))
          );
          router.refresh();
        }
      } else {
        showToast({ kind: "error", message: "更新错题状态失败，请稍后重试" });
      }
    } catch {
      showToast({ kind: "error", message: "网络异常，未能更新错题状态" });
    }
  };

  const handleToggleWrongErrorTag = async (
    item: WrongQuestionRow,
    tag: string
  ) => {
    const current = parseErrorTags(item.errorTags);
    const nextTags = current.includes(tag)
      ? current.filter((t) => t !== tag)
      : [...current, tag];

    // Optimistic local update so the pill responds immediately
    setWrongs((prev) =>
      prev.map((w) =>
        w.id === item.id ? { ...w, errorTags: JSON.stringify(nextTags) } : w
      )
    );
    setTaggingWrongId(item.id);
    try {
      const res = await fetch("/api/review/wrong", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, errorTags: nextTags }),
      });
      if (res.ok) {
        const json = (await res.json()) as { item: WrongQuestionRow | null };
        if (json.item) {
          setWrongs((prev) =>
            prev.map((w) => (w.id === item.id ? json.item! : w))
          );
          router.refresh();
        }
      } else {
        // Revert on failure
        setWrongs((prev) =>
          prev.map((w) =>
            w.id === item.id ? { ...w, errorTags: item.errorTags } : w
          )
        );
        showToast({ kind: "error", message: "更新错因标签失败，请稍后重试" });
      }
    } catch {
      setWrongs((prev) =>
        prev.map((w) =>
          w.id === item.id ? { ...w, errorTags: item.errorTags } : w
        )
      );
      showToast({ kind: "error", message: "网络异常，错因标签未保存" });
    } finally {
      setTaggingWrongId(null);
    }
  };

  const handleDeleteWrong = async (id: number) => {
    try {
      const res = await fetch(`/api/review/wrong?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setWrongs((prev) => prev.filter((w) => w.id !== id));
        setConfirmDeleteWrongId(null);
        router.refresh();
      } else {
        showToast({ kind: "error", message: "删除错题失败，请稍后重试" });
      }
    } catch {
      showToast({ kind: "error", message: "网络异常，删除错题失败" });
    }
  };

  const handleCleanupUnanswered = async () => {
    const unansweredCount = wrongs.filter((w) => w.userAnswer === "未答").length;
    if (unansweredCount === 0) return;
    setCleaningUnanswered(true);
    setConfirmCleanupOpen(false);
    try {
      const res = await fetch("/api/review/wrong?cleanup=unanswered", {
        method: "DELETE",
      });
      if (res.ok) {
        setWrongs((prev) => prev.filter((w) => w.userAnswer !== "未答"));
        showToast({
          kind: "info",
          message: `已清理 ${unansweredCount} 条「未答」历史占位记录`,
        });
      } else {
        showToast({ kind: "error", message: "清理失败，请稍后重试" });
      }
    } catch {
      showToast({ kind: "error", message: "清理失败，请检查网络连接" });
    } finally {
      setCleaningUnanswered(false);
    }
  };

  const handleAddVocab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim() || !newMeaning.trim()) return;
    setAddingVocab(true);
    try {
      const res = await fetch("/api/review/vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: newWord.trim(),
          meaning: newMeaning.trim(),
          contextSentence: newContext.trim(),
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { item: VocabEntryRow | null };
        if (json.item) {
          setVocabs((prev) => {
            const exists = prev.some((v) => v.id === json.item!.id);
            return exists
              ? prev.map((v) => (v.id === json.item!.id ? json.item! : v))
              : [json.item!, ...prev];
          });
          setNewWord("");
          setNewMeaning("");
          setNewContext("");
        }
      }
    } finally {
      setAddingVocab(false);
    }
  };

  const handleToggleVocabMastered = async (item: VocabEntryRow) => {
    const res = await fetch("/api/review/vocab", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, mastered: item.mastered === 0 }),
    });
    if (res.ok) {
      const json = (await res.json()) as { item: VocabEntryRow | null };
      if (json.item) {
        setVocabs((prev) =>
          prev.map((v) => (v.id === item.id ? json.item! : v))
        );
      }
    }
  };

  const commitVocabDelete = useCallback(
    async (
      item: VocabEntryRow,
      originalIndex: number,
      keepalive = false
    ) => {
      try {
        const res = await fetch(`/api/review/vocab?id=${item.id}`, {
          method: "DELETE",
          keepalive,
        });
        if (!keepalive && !res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch {
        if (!keepalive) {
          setVocabs((prev) => {
            if (prev.some((v) => v.id === item.id)) return prev;
            const next = [...prev];
            next.splice(Math.min(originalIndex, next.length), 0, item);
            return next;
          });
          showToast({
            kind: "error",
            message: `删除生词「${item.word}」失败，已恢复`,
          });
        }
      }
    },
    [showToast]
  );

  const flushPendingDelete = useCallback(
    (keepalive = false) => {
      const current = pendingDeleteRef.current;
      if (!current) return;
      window.clearTimeout(current.timer);
      pendingDeleteRef.current = null;
      if (!keepalive) {
        setPendingDelete(null);
      }
      void commitVocabDelete(current.item, current.index, keepalive);
    },
    [commitVocabDelete]
  );

  useEffect(() => {
    const onPageHide = () => flushPendingDelete(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      flushPendingDelete(true);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [flushPendingDelete]);

  const handleDeleteVocab = (item: VocabEntryRow) => {
    // Commit any previous pending delete immediately before starting the new 5s undo window
    if (pendingDeleteRef.current) {
      flushPendingDelete(false);
    }
    const idx = vocabs.findIndex((v) => v.id === item.id);
    const originalIndex = idx >= 0 ? idx : 0;
    setVocabs((prev) => prev.filter((v) => v.id !== item.id));

    const timer = window.setTimeout(() => {
      pendingDeleteRef.current = null;
      setPendingDelete(null);
      void commitVocabDelete(item, originalIndex, false);
    }, 5000);

    pendingDeleteRef.current = { item, index: originalIndex, timer };
    setPendingDelete({ item, index: originalIndex });
  };

  const handleUndoDeleteVocab = () => {
    const current = pendingDeleteRef.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    pendingDeleteRef.current = null;
    setPendingDelete(null);
    setVocabs((prev) => {
      if (prev.some((v) => v.id === current.item.id)) return prev;
      const next = [...prev];
      next.splice(Math.min(current.index, next.length), 0, current.item);
      return next;
    });
  };

  const paperOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of wrongs) {
      if (!map.has(w.paperId)) {
        map.set(w.paperId, w.paperTitle);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [wrongs]);

  const legacyUnansweredCount = useMemo(
    () => wrongs.filter((w) => w.userAnswer === "未答").length,
    [wrongs]
  );

  const wrongErrorTagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const w of wrongs) {
      for (const tag of parseErrorTags(w.errorTags)) {
        counts[tag] = (counts[tag] ?? 0) + 1;
      }
    }
    return counts;
  }, [wrongs]);

  const filteredWrongs = useMemo(() => {
    const q = wrongSearch.trim().toLowerCase();
    return wrongs.filter((w) => {
      if (wrongFilter !== "all" && w.status !== wrongFilter) return false;
      if (wrongPaperFilter !== "all" && w.paperId !== wrongPaperFilter)
        return false;
      if (
        wrongErrorTagFilter !== "all" &&
        !parseErrorTags(w.errorTags).includes(wrongErrorTagFilter)
      )
        return false;
      if (q) {
        const text =
          `${w.paperTitle} ${w.unitTitle} 第${w.questionNumber}题 ${w.promptSnapshot} ${w.note} ${parseErrorTags(w.errorTags).join(" ")}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [wrongs, wrongFilter, wrongPaperFilter, wrongErrorTagFilter, wrongSearch]);

  const visibleWrongs = filteredWrongs.slice(0, wrongVisibleLimit);

  const filteredVocabs = useMemo(() => {
    const q = vocabSearch.trim().toLowerCase();
    const list = vocabs.filter((v) => {
      if (vocabFilter === "learning" && v.mastered !== 0) return false;
      if (vocabFilter === "mastered" && v.mastered !== 1) return false;
      if (q) {
        const text = `${v.word} ${v.meaning} ${v.contextSentence}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (vocabSort === "alpha") {
      sorted.sort((a, b) =>
        a.word.localeCompare(b.word, "en", { sensitivity: "base" })
      );
    } else if (vocabSort === "due") {
      sorted.sort((a, b) => {
        const aDue = a.mastered === 0 && isVocabDue(a) ? 0 : 1;
        const bDue = b.mastered === 0 && isVocabDue(b) ? 0 : 1;
        if (aDue !== bDue) return aDue - bDue;
        if (a.mastered !== b.mastered) return a.mastered - b.mastered;
        const aNext = a.nextReviewAt ? Date.parse(a.nextReviewAt) : 0;
        const bNext = b.nextReviewAt ? Date.parse(b.nextReviewAt) : 0;
        if (aNext !== bNext) return aNext - bNext;
        return (b.createdAt || b.updatedAt).localeCompare(
          a.createdAt || a.updatedAt
        );
      });
    } else {
      sorted.sort((a, b) => {
        const cmp = (b.createdAt || b.updatedAt).localeCompare(
          a.createdAt || a.updatedAt
        );
        return cmp !== 0 ? cmp : b.id - a.id;
      });
    }
    return sorted;
  }, [vocabs, vocabFilter, vocabSearch, vocabSort]);

  const visibleVocabs = filteredVocabs.slice(0, vocabVisibleLimit);

  const unresolvedCount = wrongs.filter((w) => w.status === "unresolved").length;
  const dueWrongs = useMemo(() => {
    const nowMs = Date.now();
    return wrongs.filter((w) => {
      if (w.status !== "unresolved") return false;
      if (!w.nextReviewAt) return true;
      const ms = Date.parse(w.nextReviewAt);
      return Number.isNaN(ms) || ms <= nowMs;
    });
  }, [wrongs]);
  const wrongSrsQueue = dueWrongs.length > 0 ? dueWrongs : wrongs.filter((w) => w.status === "unresolved");
  const learningVocabCount = vocabs.filter((v) => v.mastered === 0).length;
  const dueVocabs = useMemo(() => vocabs.filter((v) => isVocabDue(v)), [vocabs]);
  const studyQueue = dueVocabs.length > 0 ? dueVocabs : vocabs;
  const hasExportableContent = wrongs.length > 0 || vocabs.length > 0;

  const [oneLineReasons, setOneLineReasons] = useState<Record<string, string>>(
    {}
  );

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const w of wrongs) {
      const stored = readWrongReason(userId, w.paperId, w.questionId);
      if (stored?.text) {
        next[`${w.paperId}::${w.questionId}`] = stored.text;
      }
    }
    setOneLineReasons(next);
  }, [userId, wrongs]);

  const handleExportMarkdown = useCallback(async () => {
    try {
      const res = await fetch("/api/export/markdown", { cache: "no-store" });
      if (!res.ok) {
        window.location.assign("/api/export/markdown");
        return;
      }
      const rawMarkdown = await res.text();
      const reasonItems = wrongs
        .map((w) => ({
          paperId: w.paperId,
          questionNumber: w.questionNumber,
          reason:
            oneLineReasons[`${w.paperId}::${w.questionId}`] ??
            readWrongReason(userId, w.paperId, w.questionId)?.text ??
            "",
        }))
        .filter((item) => item.reason.length > 0);
      const enriched = injectOneLineReasonsIntoMarkdown(
        rawMarkdown,
        reasonItems
      );
      const blob = new Blob([enriched], {
        type: "text/markdown;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cet4-review-${dateStr}.md`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      window.location.assign("/api/export/markdown");
    }
  }, [wrongs, oneLineReasons, userId]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header + One-Click Markdown Export */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-3xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:flex-row sm:items-center sm:p-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            错题与生词本
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            游客也能记录错题与生词，登录后自动合并到账号
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!hasExportableContent) {
                showToast({
                  kind: "info",
                  message:
                    "还没有可打印的复盘内容：先做一套真题并交卷，错题与生词会自动收录到这里。",
                });
                return;
              }
              window.print();
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:min-h-0"
            title="以 A4 清爽排版打印或另存为 PDF"
          >
            <Printer className="h-4 w-4" />
            <span>打印 / 存 PDF</span>
          </button>
          <a
            href="/api/export/markdown"
            download
            onClick={(e) => {
              e.preventDefault();
              if (!hasExportableContent) {
                showToast({
                  kind: "info",
                  message:
                    "还没有可导出的内容：先做一套真题并交卷，错题与生词会自动收录到这里。",
                });
                return;
              }
              void handleExportMarkdown();
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--accent)] sm:min-h-0"
          >
            <Download className="h-4 w-4" />
            <span>导出 Markdown</span>
          </a>
        </div>
      </div>

      {/* Main Switch Tabs */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="复盘模块切换"
          className="grid w-full grid-cols-3 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-1 text-xs sm:inline-flex sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "wrong"}
            onClick={() => handleTabChange("wrong")}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-2 py-2 font-semibold tabular-nums transition sm:min-h-0 sm:gap-1.5 sm:px-4 ${
              tab === "wrong"
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">错题 ({wrongs.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "vocab"}
            onClick={() => handleTabChange("vocab")}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-2 py-2 font-semibold tabular-nums transition sm:min-h-0 sm:gap-1.5 sm:px-4 ${
              tab === "vocab"
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">生词本 ({vocabs.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "stats"}
            onClick={() => handleTabChange("stats")}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-2 py-2 font-semibold transition sm:min-h-0 sm:gap-1.5 sm:px-4 ${
              tab === "stats"
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">学习诊断</span>
          </button>
        </div>

        {tab === "wrong" ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: "all", label: "全部" },
                { id: "unresolved", label: `待攻克 (${unresolvedCount})` },
                {
                  id: "resolved",
                  label: `已改对 (${wrongs.length - unresolvedCount})`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setWrongFilter(f.id);
                  setWrongVisibleLimit(20);
                }}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 py-1 tabular-nums transition sm:min-h-0 sm:min-w-0 ${
                  wrongFilter === f.id
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                {f.label}
              </button>
            ))}
            {wrongSrsQueue.length > 0 && !wrongSrsOpen && (
              <button
                type="button"
                onClick={() => setWrongSrsOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1 font-semibold text-white tabular-nums shadow-xs transition hover:brightness-95 sm:min-h-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {dueWrongs.length > 0
                    ? `到期错题连刷 (${dueWrongs.length})`
                    : `错题集中连刷 (${wrongSrsQueue.length})`}
                </span>
              </button>
            )}
            {legacyUnansweredCount > 0 && (
              confirmCleanupOpen ? (
                <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-900 tabular-nums">
                  <span>清理 {legacyUnansweredCount} 条「未答」？</span>
                  <button
                    type="button"
                    disabled={cleaningUnanswered}
                    onClick={handleCleanupUnanswered}
                    className="rounded bg-amber-700 px-2 py-0.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    确认
                  </button>
                  <button
                    type="button"
                    disabled={cleaningUnanswered}
                    onClick={() => setConfirmCleanupOpen(false)}
                    className="rounded border border-amber-300 bg-white px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cleaningUnanswered}
                  onClick={() => setConfirmCleanupOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800 tabular-nums transition hover:bg-amber-100 disabled:opacity-50 sm:min-h-0"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>清理历史「未答」({legacyUnansweredCount})</span>
                </button>
              )
            )}
          </div>
        ) : tab === "vocab" ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setMaskMeanings((v) => !v);
                setRevealedVocabIds({});
              }}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1 transition sm:min-h-0 ${
                maskMeanings
                  ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                  : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
              }`}
            >
              {maskMeanings ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>自测遮盖中</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>遮住释义自测</span>
                </>
              )}
            </button>
            {(
              [
                { id: "all", label: "全部" },
                { id: "learning", label: `复习中 (${learningVocabCount})` },
                {
                  id: "mastered",
                  label: `已掌握 (${vocabs.length - learningVocabCount})`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setVocabFilter(f.id);
                  setVocabVisibleLimit(20);
                }}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 py-1 tabular-nums transition sm:min-h-0 sm:min-w-0 ${
                  vocabFilter === f.id
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                {f.label}
              </button>
            ))}
            <label className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 py-1 text-[var(--ink-muted)] sm:min-h-0 sm:px-2.5">
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span className="sr-only">排序方式</span>
              <select
                value={vocabSort}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "recent" || val === "alpha" || val === "due") {
                    setVocabSort(val);
                  }
                }}
                aria-label="生词排序方式"
                className="bg-transparent text-base font-medium text-[var(--ink)] focus:outline-none sm:text-xs"
              >
                <option value="recent">最近收藏</option>
                <option value="due">待复习优先</option>
                <option value="alpha">字母 A-Z</option>
              </select>
            </label>
          </div>
        ) : null}
      </div>

      {/* Study Stats & Weakest-Section Dashboard Tab */}
      {tab === "stats" && <StatsDashboard stats={initialStats} />}

      {/* Wrong Questions Tab */}
      {tab === "wrong" && (
        <div className="space-y-3">
          {wrongSrsOpen && wrongSrsQueue.length > 0 && (
            <WrongStudyPanel
              queue={wrongSrsQueue}
              onUpdated={(updated) =>
                setWrongs((prev) =>
                  prev.map((w) => (w.id === updated.id ? updated : w))
                )
              }
              onClose={() => setWrongSrsOpen(false)}
            />
          )}

          {/* Paper Filter + Search */}
          {wrongs.length > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-3 shadow-xs sm:flex-row sm:items-center">
              {paperOptions.length > 1 && (
                <select
                  value={wrongPaperFilter}
                  onChange={(e) => {
                    setWrongPaperFilter(e.target.value);
                    setWrongVisibleLimit(20);
                  }}
                  aria-label="按试卷筛选错题"
                  className="min-h-[44px] rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-base font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:min-h-0 sm:max-w-xs sm:text-xs"
                >
                  <option value="all">全部试卷（{paperOptions.length} 套）</option>
                  {paperOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                <input
                  type="text"
                  value={wrongSearch}
                  onChange={(e) => {
                    setWrongSearch(e.target.value);
                    setWrongVisibleLimit(20);
                  }}
                  placeholder="搜索题干、笔记、题号或试卷名…"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-1.5 pl-8 pr-10 text-base text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:min-h-0 sm:pr-8 sm:text-xs"
                />
                {wrongSearch && (
                  <button
                    type="button"
                    onClick={() => setWrongSearch("")}
                    className="absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] sm:right-2 sm:h-6 sm:w-6"
                    aria-label="清空错题搜索"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <span className="shrink-0 text-xs text-[var(--ink-muted)] tabular-nums">
                共匹配 {filteredWrongs.length} 条
              </span>
            </div>
          )}

          {/* Error-tag quick filter pills */}
          {wrongs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-4 py-2 shadow-xs">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
                <Tag className="h-3 w-3" />
                <span>错因筛选</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setWrongErrorTagFilter("all");
                  setWrongVisibleLimit(20);
                }}
                className={`inline-flex min-h-[44px] items-center rounded-full px-3 py-1 text-[11px] transition sm:min-h-0 sm:px-2.5 sm:py-0.5 ${
                  wrongErrorTagFilter === "all"
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                }`}
              >
                全部错因
              </button>
              {READING_ERROR_TAGS.map((tag) => {
                const count = wrongErrorTagCounts[tag] ?? 0;
                const active = wrongErrorTagFilter === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setWrongErrorTagFilter(active ? "all" : tag);
                      setWrongVisibleLimit(20);
                    }}
                    className={`inline-flex min-h-[44px] items-center rounded-full px-3 py-1 text-[11px] tabular-nums transition sm:min-h-0 sm:px-2.5 sm:py-0.5 ${
                      active
                        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                        : count > 0
                          ? "font-medium text-[var(--ink)] hover:bg-[var(--paper-subtle)]"
                          : "font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {tag}
                    {count > 0 && (
                      <span className="ml-1 font-semibold opacity-70">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {filteredWrongs.length === 0 ? (
            wrongs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-12 text-center text-sm text-[var(--ink-muted)]">
                <p className="text-[var(--ink)]">
                  <strong className="font-semibold">还没有错题记录</strong> —— 交卷后做错的题会自动收录到这里，
                  <strong className="font-semibold">无需先注册</strong>。
                </p>
                <div className="mt-4 flex justify-center">
                  <Link
                    href="/"
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95"
                  >
                    去练一套完整卷
                  </Link>
                </div>
                <p className="mt-3 text-xs text-[var(--ink-muted)]">
                  想先试试？在阅读/听力页点任意英文单词即可加入生词本。
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-12 text-center text-sm text-[var(--ink-muted)]">
                当前筛选下没有匹配的错题，换个关键词或筛选条件试试。
                <button
                  type="button"
                  onClick={() => {
                    setWrongFilter("all");
                    setWrongPaperFilter("all");
                    setWrongErrorTagFilter("all");
                    setWrongSearch("");
                  }}
                  className="ml-2 font-medium text-[var(--accent)] underline"
                >
                  重置筛选
                </button>
              </div>
            )
          ) : (
            <>
              {visibleWrongs.map((item) => {
                const itemTags = parseErrorTags(item.errorTags);
                const reasonKey = `${item.paperId}::${item.questionId}`;
                const oneLineReason = oneLineReasons[reasonKey] ?? "";
                return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            item.status === "resolved"
                              ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                              : "bg-[var(--wrong-soft)] text-[var(--wrong)]"
                          }`}
                        >
                          {item.status === "resolved" ? "已改对" : "待攻克"}
                        </span>
                        <span className="font-semibold text-[var(--ink)] tabular-nums">
                          第 {item.questionNumber} 题
                        </span>
                        <span className="text-[var(--ink-muted)]">
                          {item.paperTitle} · {item.unitTitle}
                        </span>
                      </div>

                      <p className="font-reading pt-1 text-sm font-medium text-[var(--ink)]">
                        {item.promptSnapshot}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-1 text-xs tabular-nums">
                        <span className="text-[var(--wrong)]">
                          我的误选：<strong>{item.userAnswer}</strong>
                        </span>
                        <span className="text-[var(--correct)]">
                          正确答案：<strong>{item.correctAnswer}</strong>
                        </span>
                        <span className="text-[var(--ink-muted)]">
                          累计错 {item.wrongCount} 次
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/practice/${item.paperId}?unit=${encodeURIComponent(item.unitId)}&q=${encodeURIComponent(item.questionId)}&mode=review`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>回看原题</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleToggleWrongStatus(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:border-[var(--correct)] hover:text-[var(--correct)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          {item.status === "resolved" ? "标为待攻克" : "标为已改对"}
                        </span>
                      </button>
                      {confirmDeleteWrongId === item.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteWrong(item.id)}
                            className="rounded-lg bg-[var(--wrong)] px-2 py-1 text-[11px] font-semibold text-white hover:brightness-95"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWrongId(null)}
                            className="rounded-lg border border-[var(--paper-border)] px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWrongId(item.id)}
                          className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--wrong-soft)] hover:text-[var(--wrong)]"
                          title="删除此条错题"
                          aria-label="删除此条错题"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {oneLineReason && (
                    <div className="mt-3">
                      <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950">
                        一句话错因：{oneLineReason}
                      </span>
                    </div>
                  )}

                  {/* Quick reading error-tag tagging (reading questions only) */}
                  {item.partType === "reading" && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--paper-border)] pt-3">
                      <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                        <Tag className="h-3 w-3" />
                        <span>错因标注</span>
                      </span>
                      {READING_ERROR_TAGS.map((tag) => {
                        const active = itemTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            disabled={taggingWrongId === item.id}
                            onClick={() => handleToggleWrongErrorTag(item, tag)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-60 ${
                              active
                                ? "border-rose-300 bg-amber-100 text-rose-700"
                                : "border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink-muted)] hover:border-rose-300 hover:text-rose-600"
                            }`}
                          >
                            {active && <Check className="h-3 w-3" />}
                            <span>{tag}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* One-Line Wrong Reason (local-only, reading & listening) */}
                  <div className="mt-3 border-t border-[var(--paper-border)] pt-3">
                    <WrongReasonPicker
                      userId={userId}
                      paperId={item.paperId}
                      questionId={item.questionId}
                      compact
                      value={oneLineReason}
                      onChange={(nextText) =>
                        setOneLineReasons((prev) => {
                          const next = { ...prev };
                          if (nextText) {
                            next[reasonKey] = nextText;
                          } else {
                            delete next[reasonKey];
                          }
                          return next;
                        })
                      }
                    />
                  </div>

                  {/* Personal Note Editor */}
                  <div className="mt-3 flex flex-col gap-2 border-t border-[var(--paper-border)] pt-3 sm:flex-row">
                    <input
                      type="text"
                      aria-label={`第 ${item.questionNumber} 题错因笔记`}
                      value={wrongNotes[item.id] ?? ""}
                      onChange={(e) =>
                        setWrongNotes((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveWrongNote(item.id);
                        }
                      }}
                      placeholder="记录错因笔记（按回车保存，如：生词障碍 / 同义替换没听出 / 偷换概念）…"
                      className="flex-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveWrongNote(item.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {savedNoticeId === item.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--correct)]" />
                          <span className="text-[var(--correct)]">已保存</span>
                        </>
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" />
                          <span>保存笔记</span>
                        </>
                      )}
                    </button>
                  </div>
                </article>
                );
              })}

              {filteredWrongs.length > visibleWrongs.length && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setWrongVisibleLimit((n) => n + 20)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <ChevronDown className="h-4 w-4" />
                    <span className="tabular-nums">
                      加载更多错题（剩余 {filteredWrongs.length - visibleWrongs.length}{" "}
                      条）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Vocab Book Tab */}
      {tab === "vocab" && (
        <div className="space-y-4">
          {/* Flashcard / Dictation Study Studio */}
          {studyMode && (
            <VocabStudyPanel
              key={studyMode}
              mode={studyMode}
              queue={studyQueue}
              onRated={(updated) =>
                setVocabs((prev) =>
                  prev.map((v) => (v.id === updated.id ? updated : v))
                )
              }
              onSpeak={speakWord}
              onClose={() => setStudyMode(null)}
              onError={(message) => showToast({ kind: "error", message })}
            />
          )}

          {/* Study Mode Launchers + Search + Collapsible Manual Add Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            {vocabs.length > 0 && !studyMode && (
              <>
                <button
                  type="button"
                  onClick={() => setStudyMode("flashcard")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white tabular-nums shadow-xs transition hover:brightness-95 sm:min-h-0"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    闪卡复习
                    {dueVocabs.length > 0 ? `（${dueVocabs.length}）` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudyMode("dictation")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-4 py-2 text-xs font-semibold text-[var(--accent)] transition hover:brightness-95 sm:min-h-0"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>听写拼读自测</span>
                </button>
              </>
            )}
            {vocabs.length > 0 && (
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                <input
                  type="text"
                  value={vocabSearch}
                  onChange={(e) => {
                    setVocabSearch(e.target.value);
                    setVocabVisibleLimit(20);
                  }}
                  placeholder="搜索生词、释义或例句…"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] py-2 pl-8 pr-10 text-base text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none sm:min-h-0 sm:pr-8 sm:text-xs"
                />
                {vocabSearch && (
                  <button
                    type="button"
                    onClick={() => setVocabSearch("")}
                    className="absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] sm:right-2.5 sm:h-6 sm:w-6"
                    aria-label="清空生词搜索"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowAddVocabForm((v) => !v)}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-4 py-2 text-xs font-semibold transition sm:min-h-0 ${
                showAddVocabForm
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddVocabForm ? "收起添加表单" : "手动添加生词"}</span>
            </button>
          </div>

          {showAddVocabForm && (
            <form
              onSubmit={handleAddVocab}
              className="grid gap-2 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:grid-cols-12"
            >
              <input
                type="text"
                required
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="英文单词（如 resilient）"
                className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:col-span-3"
              />
              <input
                type="text"
                required
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="中文释义"
                className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:col-span-3"
              />
              <input
                type="text"
                value={newContext}
                onChange={(e) => setNewContext(e.target.value)}
                placeholder="原文例句（可选）"
                className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:col-span-4"
              />
              <button
                type="submit"
                disabled={addingVocab}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50 sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>确认添加</span>
              </button>
            </form>
          )}

          {filteredVocabs.length === 0 ? (
            vocabs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-12 text-center text-sm text-[var(--ink-muted)]">
                <p>
                  暂无生词记录。在阅读或听力页面点击任意英文单词即可弹出释义并一键加入生词本，无需先注册。
                </p>
                <div className="mt-2">
                  <Link
                    href="/drill?topic=careful_reading"
                    className="inline-flex min-h-[44px] items-center px-1 text-[var(--accent)] underline"
                  >
                    去读一篇真题
                  </Link>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-surface)] p-12 text-center text-sm text-[var(--ink-muted)]">
                <span>没有匹配的生词，换个关键词试试</span>
                <div className="mt-3 flex justify-center gap-2">
                  {vocabSearch.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVocabSearch("")}
                      className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      清空搜索
                    </button>
                  )}
                  {vocabFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setVocabFilter("all")}
                      className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      查看全部生词
                    </button>
                  )}
                </div>
              </div>
            )
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                {visibleVocabs.map((v) => {
                  const isHidden = maskMeanings && !revealedVocabIds[v.id];
                  const isLongMeaning =
                    v.meaning.length > 56 || v.meaning.includes("\n");
                  const isMeaningExpanded = Boolean(expandedMeaningIds[v.id]);
                  return (
                    <article
                      key={v.id}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-reading text-lg font-bold text-[var(--ink)]">
                              {v.word}
                            </span>
                            {v.phonetic && (
                              <span className="text-xs text-[var(--ink-muted)]">
                                {v.phonetic}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => speakWord(v.word)}
                              className="rounded-lg p-2 text-[var(--ink-muted)] hover:bg-[var(--paper-subtle)] hover:text-[var(--accent)]"
                              title="朗读发音"
                              aria-label="朗读发音"
                            >
                              <Volume2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleVocabMastered(v)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                v.mastered
                                  ? "bg-[var(--correct-soft)] text-[var(--correct)]"
                                  : "bg-[var(--paper-subtle)] text-[var(--ink-muted)] hover:text-[var(--correct)]"
                              }`}
                            >
                              {v.mastered ? "已掌握" : "复习中"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVocab(v)}
                              className="rounded-lg p-2 text-[var(--ink-muted)] hover:bg-[var(--wrong-soft)] hover:text-[var(--wrong)]"
                              title="移出生词本"
                              aria-label="移出生词本"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3">
                          {isHidden ? (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedVocabIds((prev) => ({
                                  ...prev,
                                  [v.id]: true,
                                }))
                              }
                              className="w-full rounded-lg border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-2 text-left text-xs text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              点击显示释义（自测模式）
                            </button>
                          ) : (
                            <div>
                              <p
                                className={`text-sm leading-relaxed text-[var(--ink)] ${
                                  isLongMeaning && !isMeaningExpanded
                                    ? "line-clamp-2"
                                    : ""
                                }`}
                              >
                                {v.meaning}
                              </p>
                              {isLongMeaning && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedMeaningIds((prev) => ({
                                      ...prev,
                                      [v.id]: !prev[v.id],
                                    }))
                                  }
                                  className="mt-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                                >
                                  {isMeaningExpanded ? "收起" : "展开完整释义"}
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {v.contextSentence && (
                          <p className="font-reading mt-2 rounded-lg bg-[var(--paper-bg)] px-3 py-2 text-xs italic leading-relaxed text-[var(--ink-muted)]">
                            “{v.contextSentence}”
                          </p>
                        )}
                      </div>

                      {v.paperId && v.unitId && (
                        <div className="mt-3 flex justify-end border-t border-[var(--paper-border)] pt-2">
                          <Link
                            href={`/practice/${v.paperId}?unit=${encodeURIComponent(v.unitId)}&mode=review`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--accent)]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>回到出处篇目</span>
                          </Link>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {filteredVocabs.length > visibleVocabs.length && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVocabVisibleLimit((n) => n + 20)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-5 py-2.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <ChevronDown className="h-4 w-4" />
                    <span className="tabular-nums">
                      加载更多生词（剩余 {filteredVocabs.length - visibleVocabs.length}{" "}
                      个）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {/* Floating Undo & Status Toast */}
      {(pendingDelete || toast) && (
        <div className="fixed bottom-5 right-5 z-50 flex max-w-sm flex-col gap-2">
          {pendingDelete && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--paper-border)] bg-[var(--ink)] px-4 py-2.5 text-xs text-white shadow-lg">
              <span>已移出生词「{pendingDelete.item.word}」 · 5 秒内可撤销</span>
              <button
                type="button"
                onClick={handleUndoDeleteVocab}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 font-semibold text-white hover:brightness-110"
              >
                <RotateCcw className="h-3 w-3" />
                <span>撤销</span>
              </button>
            </div>
          )}
          {toast && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs shadow-lg ${
                toast.kind === "error"
                  ? "border-rose-200 bg-rose-50 text-rose-800"
                  : "border-[var(--paper-border)] bg-[var(--paper-surface)] text-[var(--ink)]"
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="rounded p-0.5 opacity-70 hover:opacity-100"
                aria-label="关闭提示"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
