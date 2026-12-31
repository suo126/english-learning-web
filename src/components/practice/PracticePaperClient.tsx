"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import type { Paper } from "@/lib/schema/paper";
import type { PaperAudioRuntimeStatus } from "@/lib/papers/audio";
import { getPracticeNotice } from "@/lib/papers/library-clarity";
import type { ClientPaper, PaperCompleteness } from "@/lib/papers/types";
import { PracticeWorkspace } from "./PracticeWorkspace";

export interface PaperAudioInfo {
  status: PaperAudioRuntimeStatus;
  audioUrl: string | null;
  durationSec: number | null;
}

interface AttemptRow {
  id: string;
  scope: string;
  mode: string;
  answersJson: string;
  eliminatedJson?: string | null;
  objectiveCorrect: number;
  objectiveTotal: number;
  estimatedScore: number | null;
  submittedAt: string;
}

interface WrongRow {
  id?: number;
  questionId: string;
  unitId: string;
  status: string;
  errorTags: string | string[];
}

interface PaperPayload {
  paper: Paper;
  audio?: PaperAudioInfo;
}

interface MePaperPayload {
  userId?: string | null;
  attempts: AttemptRow[];
  wrongQuestionIds: string[];
  paperWrongs: WrongRow[];
  draft: null;
}

interface PracticePaperClientProps {
  paperId: string;
  initialPaper: ClientPaper;
  version?: string;
  missingAudioUnits?: number;
}

/**
 * The page shell is static: only the sanitized paper (no answers) is inlined at
 * build time. Paper content and personal progress are fetched independently in
 * parallel: the workspace mounts immediately as soon as the edge-cached paper
 * arrives, while personal progress merges safely in the background.
 */
export function PracticePaperClient({
  paperId,
  initialPaper,
  version,
  missingAudioUnits,
}: PracticePaperClientProps) {
  const [paperPayload, setPaperPayload] = useState<PaperPayload | null>(null);
  const [mePayload, setMePayload] = useState<MePaperPayload | null>(null);
  const [meRevision, setMeRevision] = useState(0);
  const [authEpoch, setAuthEpoch] = useState(0);
  const [meLoadError, setMeLoadError] = useState(false);
  const [retryingMe, setRetryingMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const meSettledRef = useRef(false);
  const lastSettledUserIdRef = useRef<string | null>(null);

  const fetchMePaper = useCallback(async (id: string) => {
    const encodedId = encodeURIComponent(id);
    const res = await fetch(`/api/me/paper?paperId=${encodedId}`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as MePaperPayload;
  }, []);

  // Reset per-paper refs when navigating between different papers
  useEffect(() => {
    meSettledRef.current = false;
    lastSettledUserIdRef.current = null;
    setPaperPayload(null);
    setMePayload(null);
    setMeRevision(0);
    setAuthEpoch(0);
    setMeLoadError(false);
  }, [paperId]);

  // 1. Fetch edge-cached paper content independently — unblocks workspace immediately
  useEffect(() => {
    let alive = true;
    setError(null);
    const encodedId = encodeURIComponent(paperId);
    const effectiveVersion = version || initialPaper.version;
    const paperUrl = effectiveVersion
      ? `/api/papers/${encodedId}?v=${encodeURIComponent(effectiveVersion)}`
      : `/api/papers/${encodedId}`;

    fetch(paperUrl, { cache: "default" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as PaperPayload;
      })
      .then((paperData) => {
        if (!alive) return;
        setPaperPayload(paperData);
      })
      .catch(() => {
        if (alive) setError("试卷加载失败，请检查网络后重试。");
      });

    return () => {
      alive = false;
    };
  }, [paperId, version, initialPaper.version, reloadToken]);

  // 2. Fetch personal progress independently in the background — never blocks paper render
  useEffect(() => {
    let alive = true;
    setMeLoadError(false);

    fetchMePaper(paperId)
      .then((data) => {
        if (!alive) return;
        const normalizedUserId = data.userId ?? null;
        meSettledRef.current = true;
        lastSettledUserIdRef.current = normalizedUserId;
        setMePayload(data);
        setMeLoadError(false);
        setMeRevision((v) => v + 1);
      })
      .catch(() => {
        if (!alive) return;
        setMePayload(null);
        setMeLoadError(true);
      });

    return () => {
      alive = false;
    };
  }, [paperId, reloadToken, fetchMePaper]);

  // 3. Auth change (login / register / logout): remount workspace only if identity
  // genuinely changed after initial me load had already settled.
  useEffect(() => {
    let alive = true;
    const onAuthChanged = () => {
      fetchMePaper(paperId)
        .then((data) => {
          if (!alive) return;
          const nextUserId = data.userId ?? null;
          const shouldRemount =
            meSettledRef.current && nextUserId !== lastSettledUserIdRef.current;
          meSettledRef.current = true;
          lastSettledUserIdRef.current = nextUserId;
          setMePayload(data);
          setMeLoadError(false);
          setMeRevision((v) => v + 1);
          if (shouldRemount) {
            setAuthEpoch((epoch) => epoch + 1);
          }
        })
        .catch(() => {
          if (!alive) return;
          setMePayload(null);
          setMeLoadError(true);
        });
    };
    window.addEventListener("cet4-auth-changed", onAuthChanged);
    return () => {
      alive = false;
      window.removeEventListener("cet4-auth-changed", onAuthChanged);
    };
  }, [paperId, fetchMePaper]);

  // 4. Lazy guest creation callback: after an anonymous write mints a guest cookie,
  // re-fetch /api/me/paper in the background without remounting the workspace.
  const handleIdentityMaybeChanged = useCallback(() => {
    fetchMePaper(paperId)
      .then((data) => {
        const nextUserId = data.userId ?? null;
        meSettledRef.current = true;
        lastSettledUserIdRef.current = nextUserId;
        setMePayload(data);
        setMeLoadError(false);
        setMeRevision((v) => v + 1);
      })
      .catch(() => {
        // non-blocking background refresh; keep current workspace state intact
      });
  }, [paperId, fetchMePaper]);

  const handleRetryMe = async () => {
    if (retryingMe) return;
    setRetryingMe(true);
    try {
      const data = await fetchMePaper(paperId);
      const nextUserId = data.userId ?? null;
      meSettledRef.current = true;
      lastSettledUserIdRef.current = nextUserId;
      setMePayload(data);
      setMeLoadError(false);
      setMeRevision((v) => v + 1);
    } catch {
      setMeLoadError(true);
    } finally {
      setRetryingMe(false);
    }
  };

  if (paperPayload) {
    const rawAttempts = mePayload?.attempts ?? [];
    const attemptRows = rawAttempts.map((row) => ({
      id: row.id,
      scope: row.scope,
      mode: row.mode,
      answersJson: row.answersJson,
      objectiveCorrect: row.objectiveCorrect,
      objectiveTotal: row.objectiveTotal,
      estimatedScore: row.estimatedScore,
      submittedAt: row.submittedAt,
    }));
    const latestAttempt = rawAttempts[0]
      ? {
          ...attemptRows[0],
          eliminatedJson: rawAttempts[0].eliminatedJson ?? "{}",
        }
      : null;
    const paperWrongs = mePayload?.paperWrongs ?? [];
    const unresolvedWrongs = paperWrongs
      .filter((w) => w.status === "unresolved")
      .map((w) => ({ questionId: w.questionId, unitId: w.unitId }));

    const practiceNotice = getPracticeNotice({
      completeness: initialPaper.completeness,
      missingParts: initialPaper.missingParts,
      missingAudioUnits,
    });

    return (
      <>
        {meLoadError && (
          <div
            role="status"
            className="border-b border-amber-300/70 bg-amber-50/95 px-4 py-2 text-xs text-amber-950"
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  个人作答记录暂时加载失败，当前进度会自动暂存到本机浏览器，不影响继续刷题。
                </span>
              </span>
              <button
                type="button"
                onClick={handleRetryMe}
                disabled={retryingMe}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/70 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 ${retryingMe ? "animate-spin" : ""}`}
                />
                <span>{retryingMe ? "重试中…" : "重试加载记录"}</span>
              </button>
            </div>
          </div>
        )}
        {practiceNotice && (
          <aside
            role="status"
            className="border-b border-[var(--paper-border)] bg-[var(--paper-subtle)]/80 px-4 py-2 text-xs text-[var(--ink-muted)]"
          >
            <div className="mx-auto max-w-7xl leading-relaxed">
              {practiceNotice}
            </div>
          </aside>
        )}
        <PracticeWorkspace
          key={`${paperPayload.paper.id}:${authEpoch}`}
          paper={paperPayload.paper}
          audio={paperPayload.audio}
          completeness={initialPaper.completeness as PaperCompleteness}
          latestAttempt={latestAttempt}
          paperAttempts={attemptRows}
          initialUnresolvedWrongs={unresolvedWrongs}
          initialPaperWrongs={paperWrongs}
          contentHash={initialPaper.contentHash}
          userId={mePayload?.userId ?? undefined}
          meRevision={meRevision}
          onIdentityMaybeChanged={handleIdentityMaybeChanged}
        />
      </>
    );
  }

  const counts = initialPaper.parts;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-6 shadow-xs sm:p-8">
        <p className="text-xs font-medium text-[var(--ink-muted)]">
          {initialPaper.examType.toUpperCase()} · {initialPaper.year} 年{" "}
          {initialPaper.month} 月 · 第 {initialPaper.setNumber} 套
        </p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--ink)]">
          {initialPaper.title}
        </h1>
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          {counts.reading && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              阅读{" "}
              {counts.reading.units.reduce(
                (sum, unit) => sum + unit.questions.length,
                0
              )}{" "}
              题
            </span>
          )}
          {counts.listening && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              听力{" "}
              {counts.listening.units.reduce(
                (sum, unit) => sum + unit.questions.length,
                0
              )}{" "}
              题
            </span>
          )}
          {counts.writing && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              写作
            </span>
          )}
          {counts.translation && (
            <span className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-2.5 py-1 text-[var(--ink-muted)]">
              翻译
            </span>
          )}
        </div>

        <div className="mt-6 flex items-center gap-2 text-sm text-[var(--ink-muted)]">
          {error ? (
            <>
              <span className="text-[var(--wrong)]">{error}</span>
              <button
                type="button"
                onClick={() => setReloadToken((v) => v + 1)}
                className="rounded-lg border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                重试
              </button>
            </>
          ) : (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在加载试卷与你的作答记录…</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
