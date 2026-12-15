"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  X,
} from "lucide-react";
import {
  buildDrillItemHref,
  clearDrillQueue,
  readDrillQueue,
  writeDrillQueue,
  type DrillQueueState,
} from "@/lib/practice/drill-queue";

interface DrillBannerProps {
  paperId: string;
  activeUnitId: string;
}

export function DrillBanner({ paperId, activeUnitId }: DrillBannerProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isDrillMode = searchParams.get("drill") === "1";

  const [queue, setQueue] = useState<DrillQueueState | null>(null);

  useEffect(() => {
    if (!isDrillMode) {
      setQueue(null);
      return;
    }
    const stored = readDrillQueue();
    if (!stored) {
      setQueue(null);
      return;
    }
    const matchedIdx = stored.items.findIndex(
      (item) => item.paperId === paperId && item.unitId === activeUnitId
    );
    if (matchedIdx >= 0 && matchedIdx !== stored.currentIndex) {
      const updated = { ...stored, currentIndex: matchedIdx };
      writeDrillQueue(updated);
      setQueue(updated);
    } else {
      setQueue(stored);
    }
  }, [isDrillMode, paperId, activeUnitId]);

  if (!isDrillMode || !queue || queue.items.length === 0) {
    return null;
  }

  const matchedIdx = queue.items.findIndex(
    (item) => item.paperId === paperId && item.unitId === activeUnitId
  );
  const currentIdx = matchedIdx >= 0 ? matchedIdx : queue.currentIndex;
  const total = queue.items.length;
  const prevItem = currentIdx > 0 ? queue.items[currentIdx - 1] : null;
  const nextItem = currentIdx < total - 1 ? queue.items[currentIdx + 1] : null;

  const goToIndex = (targetIdx: number) => {
    const target = queue.items[targetIdx];
    if (!target) return;
    const updated = { ...queue, currentIndex: targetIdx };
    writeDrillQueue(updated);
    setQueue(updated);
    router.push(buildDrillItemHref(target, queue.mode));
  };

  const handleExit = () => {
    clearDrillQueue();
    setQueue(null);
    router.push(`/drill?topic=${encodeURIComponent(queue.topicId)}`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/70 px-4 py-2.5 text-xs shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
          <Crosshair className="h-3 w-3" />
          <span>专项连刷</span>
        </span>
        <span className="font-bold text-[var(--ink)]">{queue.topicLabel}</span>
        <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
          第 {currentIdx + 1} / {total} 篇
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={!prevItem}
          onClick={() => goToIndex(currentIdx - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 font-medium text-[var(--ink)] transition hover:border-[var(--accent)] disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>上一篇</span>
        </button>
        <button
          type="button"
          disabled={!nextItem}
          onClick={() => goToIndex(currentIdx + 1)}
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1 font-semibold text-white transition hover:brightness-95 disabled:opacity-40"
        >
          <span>{nextItem ? "下一篇" : "已是末篇"}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <Link
          href={`/drill?topic=${encodeURIComponent(queue.topicId)}`}
          className="inline-flex items-center rounded-lg border border-[var(--paper-border)] bg-white px-2.5 py-1 font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
        >
          专项列表
        </Link>
        <button
          type="button"
          onClick={handleExit}
          className="inline-flex items-center justify-center rounded-lg border border-[var(--paper-border)] bg-white p-1 text-[var(--ink-muted)] transition hover:text-[var(--wrong)]"
          title="退出专项连刷"
          aria-label="退出专项连刷"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
