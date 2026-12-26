"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { EnrichedLabCard } from "@/app/api/lab/cards/route";
import {
  AI_COACH_PLATFORMS,
  buildAntiFluencyPrompt,
  buildCompoundOsCompactCards,
  buildCompoundOsImportPayload,
  buildCompoundOsMarkdownTable,
  buildLabMarkdownExport,
  DEFAULT_COMPOUNDOS_URL,
  normalizeCompoundOsUrl,
  type PromptTargetItem,
} from "@/lib/lab/compoundos";
import { getLocalTodayKey, isIsoOnDateKey } from "@/lib/lab/date";

export interface BridgePoolItem extends PromptTargetItem {
  key: string;
  sourceTag: string;
}

interface CompoundOsBridgeProps {
  cards: EnrichedLabCard[];
  poolItems: BridgePoolItem[];
  selectedKeys: Set<string>;
  isCustomizedSelection: boolean;
  onToggleKey: (key: string) => void;
  onResetAutoSelection: () => void;
  compoundOsUrl: string;
  onSaveCompoundOsUrl: (url: string) => void;
  onNotify: (message: string, fallbackUrl?: { label: string; href: string }) => void;
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CompoundOsBridge({
  cards,
  poolItems,
  selectedKeys,
  isCustomizedSelection,
  onToggleKey,
  onResetAutoSelection,
  compoundOsUrl,
  onSaveCompoundOsUrl,
  onNotify,
}: CompoundOsBridgeProps) {
  const [exportScope, setExportScope] = useState<"today" | "due" | "all">("all");
  const [exportFormat, setExportFormat] = useState<
    "compoundos_json" | "compact_json" | "markdown_table" | "markdown"
  >("compoundos_json");
  const [deckName, setDeckName] = useState("CET-4 Lab");
  const [urlInput, setUrlInput] = useState(compoundOsUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setUrlInput(compoundOsUrl);
  }, [compoundOsUrl]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const todayKey = getLocalTodayKey();

  const selectedPromptItems = useMemo(
    () => poolItems.filter((item) => selectedKeys.has(item.key)).slice(0, 5),
    [poolItems, selectedKeys]
  );

  // Pin all currently selected candidates at the front so 16th+ selected cards are never hidden
  const visiblePoolItems = useMemo(() => {
    const selected = poolItems.filter((item) => selectedKeys.has(item.key));
    const unselected = poolItems.filter((item) => !selectedKeys.has(item.key));
    const maxVisible = Math.max(15, selected.length);
    return [...selected, ...unselected].slice(0, maxVisible);
  }, [poolItems, selectedKeys]);

  const interrogationPrompt = useMemo(
    () =>
      buildAntiFluencyPrompt(selectedPromptItems, {
        date: todayKey,
        deck: deckName.trim() || "CET-4 Lab",
      }),
    [selectedPromptItems, todayKey, deckName]
  );

  const scopedExportCards = useMemo(() => {
    if (exportScope === "due") return cards.filter((c) => c.isDue);
    if (exportScope === "today") {
      return cards.filter(
        (c) =>
          isIsoOnDateKey(c.createdAt, todayKey) ||
          isIsoOnDateKey(c.updatedAt, todayKey)
      );
    }
    return cards;
  }, [cards, exportScope, todayKey]);

  const exportOutput = useMemo(() => {
    const effectiveDeck = deckName.trim() || "CET-4 Lab";
    if (exportFormat === "markdown_table") {
      return buildCompoundOsMarkdownTable(scopedExportCards);
    }
    if (exportFormat === "markdown") {
      return buildLabMarkdownExport(
        scopedExportCards,
        `${effectiveDeck} 语境卡导出`,
        todayKey
      );
    }
    if (exportFormat === "compact_json") {
      return JSON.stringify(
        buildCompoundOsCompactCards(scopedExportCards, effectiveDeck),
        null,
        2
      );
    }
    return JSON.stringify(
      buildCompoundOsImportPayload(scopedExportCards, { deck: effectiveDeck }),
      null,
      2
    );
  }, [scopedExportCards, exportFormat, deckName, todayKey]);

  const markCopied = (key: string) => {
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    setCopiedKey(key);
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  const handleCopyPrompt = async () => {
    const ok = await copyTextSafely(interrogationPrompt);
    if (ok) {
      markCopied("prompt");
      onNotify("已复制反流畅性错觉拷问提示词（含 CompoundOS /api/checkout 协议）");
    } else {
      onNotify("复制失败，请手动选中下方文本框内容复制");
    }
  };

  const handleCopyAndOpenAi = async (
    platform: (typeof AI_COACH_PLATFORMS)[number]
  ) => {
    const copied = await copyTextSafely(interrogationPrompt);
    markCopied(`ai:${platform.id}`);

    // Open target after copying; if browser popup blocker intervenes, surface direct link in toast
    const opened = window.open(platform.url, "_blank", "noopener,noreferrer");
    if (opened) {
      onNotify(
        copied
          ? `已复制提示词并打开 ${platform.label}，直接粘贴即可开始造句拷问`
          : `已打开 ${platform.label}（请手动复制下方提示词）`
      );
    } else {
      onNotify(
        copied
          ? `已复制提示词，浏览器拦截了新标签页，可点右侧直接打开 ${platform.label}`
          : `弹窗被拦截，请手动复制提示词并前往 ${platform.label}`,
        { label: `打开 ${platform.label}`, href: platform.url }
      );
    }
  };

  const handleCopyExport = async () => {
    const ok = await copyTextSafely(exportOutput);
    if (ok) {
      markCopied("export");
      onNotify(`已复制 ${scopedExportCards.length} 条语境卡导出数据`);
    } else {
      onNotify("复制失败，请点击下载按钮保存文件");
    }
  };

  const handleDownloadExport = () => {
    const dateSlug = getLocalTodayKey();
    if (exportFormat === "markdown" || exportFormat === "markdown_table") {
      downloadTextFile(
        `compoundos-cet4-lab-${dateSlug}.md`,
        exportOutput,
        "text/markdown;charset=utf-8"
      );
    } else {
      downloadTextFile(
        `compoundos-vocab-import-${dateSlug}.json`,
        exportOutput,
        "application/json;charset=utf-8"
      );
    }
    onNotify("已开始下载导出文件");
  };

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) {
      setUrlError(null);
      onSaveCompoundOsUrl("");
      onNotify("已清除本地保存的 CompoundOS 地址");
      return;
    }
    const normalized = normalizeCompoundOsUrl(raw);
    if (!normalized) {
      setUrlError("请输入有效的 http:// 或 https:// 地址");
      return;
    }
    setUrlError(null);
    setUrlInput(normalized);
    onSaveCompoundOsUrl(normalized);
    onNotify("已保存 CompoundOS 复利台地址（仅保存在本机浏览器）");
  };

  return (
    <div className="space-y-5">
      {/* Card 1: Anti-Fluency-Illusion AI Interrogation Prompt */}
      <section
        aria-label="AI 造句拷问提示词生成器"
        className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
      >
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>CompoundOS 联动 · 反流畅性错觉</span>
          </div>
          <h2 className="text-lg font-bold tracking-tight text-[var(--ink)] sm:text-xl">
            AI 造句拷问提示词（含{" "}
            <code
              translate="no"
              className="rounded-md bg-[var(--paper-subtle)] px-1.5 py-0.5 font-mono text-sm font-semibold text-[var(--accent)]"
            >
              /api/checkout
            </code>{" "}
            结账协议）
          </h2>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            勾选今天练过/挖到的 3–5 个词块，打包真题原句送去 AI 逐词严厉拷问：禁全文翻译、强制造句纠错、给地道替换，考完输出标准 JSON 回写复利台。
          </p>
        </div>

        {/* Selectable chips */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>
              选择本次拷问词块（已选{" "}
              <strong className="text-[var(--ink)] tabular-nums">
                {selectedPromptItems.length}
              </strong>{" "}
              / 5
              {!isCustomizedSelection && selectedPromptItems.length > 0
                ? " · 已优先选语境卡并自动补足至 3 词"
                : ""}
              ）
            </span>
            {isCustomizedSelection && (
              <button
                type="button"
                onClick={onResetAutoSelection}
                className="lab-tappable inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                恢复智能补足
              </button>
            )}
          </div>
          {poolItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 text-xs text-[var(--ink-muted)]">
              暂无候选词块，请先在「今日 2 分钟热身」或「真题语境挖句本」中练习或收藏语境卡。
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {visiblePoolItems.map((item) => {
                const isSelected = selectedKeys.has(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onToggleKey(item.key)}
                    aria-pressed={isSelected}
                    className={`lab-tappable inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--paper-border)] bg-[var(--paper-bg)] text-[var(--ink)] hover:border-[var(--accent)]/40"
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                    <span translate="no" className="truncate">
                      {item.expression}
                    </span>
                    <span className="shrink-0 text-[10px] font-normal text-[var(--ink-muted)]">
                      {item.sourceTag}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Prompt preview */}
        <div className="space-y-1.5">
          <label
            htmlFor="lab-ai-prompt-preview"
            className="block text-xs font-semibold text-[var(--ink)]"
          >
            提示词预览
          </label>
          <textarea
            id="lab-ai-prompt-preview"
            readOnly
            rows={9}
            value={interrogationPrompt}
            className="w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--ink)]"
          />
        </div>

        {/* One-click Copy + Open AI Platforms */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-xs hover:opacity-95"
          >
            {copiedKey === "prompt" ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedKey === "prompt" ? "已复制提示词" : "仅复制提示词"}</span>
          </button>

          {AI_COACH_PLATFORMS.map((platform) => (
            <button
              key={platform.id}
              type="button"
              onClick={() => void handleCopyAndOpenAi(platform)}
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50"
            >
              <span>
                {copiedKey === `ai:${platform.id}`
                  ? `已复制 · ${platform.label}`
                  : `复制并打开 ${platform.label}`}
              </span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      {/* Card 2: CompoundOS Compatible Export */}
      <section
        aria-label="CompoundOS 兼容导出"
        className="space-y-4 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
      >
        <div className="space-y-1">
          <h2 className="text-lg font-bold tracking-tight text-[var(--ink)] sm:text-xl">
            导出 CompoundOS 兼容 JSON / Markdown
          </h2>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            直接匹配 CompoundOS <code translate="no">vocab/import</code> 字段（
            <code translate="no">deck</code>、<code translate="no">word</code>、
            <code translate="no">meaning</code>、<code translate="no">example</code>
            ），完整包附 <code translate="no">cards</code> 数组、音频时间戳与 FSRS 状态。
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor="lab-export-scope"
              className="block text-xs font-semibold text-[var(--ink)]"
            >
              导出范围
            </label>
            <select
              id="lab-export-scope"
              value={exportScope}
              onChange={(e) =>
                setExportScope(e.target.value as "today" | "due" | "all")
              }
              className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base text-[var(--ink)] sm:text-xs"
            >
              <option value="all">全部语境卡（{cards.length}）</option>
              <option value="today">今日新增/复习</option>
              <option value="due">当前到期复习</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lab-export-format"
              className="block text-xs font-semibold text-[var(--ink)]"
            >
              导出格式
            </label>
            <select
              id="lab-export-format"
              value={exportFormat}
              onChange={(e) =>
                setExportFormat(
                  e.target.value as
                    | "compoundos_json"
                    | "compact_json"
                    | "markdown_table"
                    | "markdown"
                )
              }
              className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base text-[var(--ink)] sm:text-xs"
            >
              <option value="compoundos_json">CompoundOS vocab/import JSON（完整包）</option>
              <option value="compact_json">精简卡片数组 JSON（核心字段）</option>
              <option value="markdown_table">CompoundOS 词表 Markdown 表格</option>
              <option value="markdown">Markdown 复盘稿 (.md)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="lab-export-deck"
              className="block text-xs font-semibold text-[var(--ink)]"
            >
              目标 Deck 名称
            </label>
            <input
              id="lab-export-deck"
              type="text"
              value={deckName}
              onChange={(e) => setDeckName(e.target.value)}
              autoComplete="off"
              className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-surface)] px-3 text-base text-[var(--ink)] sm:text-xs"
            />
          </div>
        </div>

        <pre className="max-h-64 overflow-auto rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
          {exportOutput}
        </pre>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyExport()}
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white"
          >
            {copiedKey === "export" ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {copiedKey === "export"
                ? "已复制导出内容"
                : `复制（${scopedExportCards.length} 条）`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadExport}
            className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-4 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              下载{" "}
              {exportFormat === "markdown" || exportFormat === "markdown_table"
                ? "Markdown"
                : "JSON"}{" "}
              文件
            </span>
          </button>
        </div>
      </section>

      {/* Card 3: CompoundOS Base URL Setting (localStorage only) */}
      <section
        aria-label="CompoundOS 复利台快捷地址设置"
        className="space-y-3 rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-4 shadow-xs sm:p-6"
      >
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[var(--ink)]">
            个人复利台 CompoundOS 快捷返回设置
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            仅保存在当前浏览器 <code translate="no">localStorage</code>，不上传服务器。设置后顶部栏会显示一键回访按钮。
          </p>
        </div>

        <form onSubmit={handleSaveUrl} className="space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="lab-compoundos-url" className="sr-only">
              CompoundOS 复利台地址
            </label>
            <div className="relative flex-1">
              <Link2
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id="lab-compoundos-url"
                type="url"
                inputMode="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                autoComplete="off"
                spellCheck={false}
                placeholder={`${DEFAULT_COMPOUNDOS_URL}…`}
                className="min-h-[44px] w-full rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] py-2 pr-3 pl-9 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 sm:text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setUrlInput(DEFAULT_COMPOUNDOS_URL);
                  setUrlError(null);
                }}
                className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                填入默认地址
              </button>
              <button
                type="submit"
                className="lab-tappable inline-flex min-h-[44px] items-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
              >
                保存地址
              </button>
              {compoundOsUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlInput("");
                    setUrlError(null);
                    onSaveCompoundOsUrl("");
                    onNotify("已清空 CompoundOS 地址");
                  }}
                  aria-label="清空已保存地址"
                  className="lab-tappable inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--paper-border)] bg-[var(--paper-bg)] px-3 text-xs text-[var(--ink-muted)] hover:text-[var(--wrong)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>清除</span>
                </button>
              )}
            </div>
          </div>

          {urlError && (
            <p role="alert" className="text-xs font-medium text-[var(--wrong)]">
              {urlError}
            </p>
          )}
        </form>

        {compoundOsUrl && (
          <div className="pt-1">
            <a
              href={compoundOsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="lab-tappable inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 text-xs font-semibold text-[var(--accent)]"
            >
              <span>立即前往 CompoundOS 复利台</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
