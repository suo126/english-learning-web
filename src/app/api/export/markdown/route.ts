import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { peekIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import {
  dictCache,
  vocabEntries,
  wrongQuestions,
  type VocabEntryRow,
  type WrongQuestionRow,
} from "@/lib/db/schema";
import { normalizeWord, wordCandidates } from "@/lib/dict/service";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "@/lib/http/paper-cache";

export const dynamic = "force-dynamic";

function escapePipe(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function buildMarkdownExport(params: {
  wrongs: WrongQuestionRow[];
  vocabs: VocabEntryRow[];
  cachedPhonetics: Map<string, string>;
  dateStr: string;
}): string {
  const { wrongs, vocabs, cachedPhonetics, dateStr } = params;
  const lines: string[] = [];

  lines.push(`# CET-4 Studio 复盘导出 (${dateStr})`);
  lines.push("");
  lines.push(
    `> 导出统计：错题 **${wrongs.length}** 道（未攻克 ${wrongs.filter((w) => w.status === "unresolved").length} 道） · 生词 **${vocabs.length}** 个（已掌握 ${vocabs.filter((v) => v.mastered === 1).length} 个）`
  );
  lines.push("");

  // Section 1: Wrong Questions
  lines.push("## 一、错题复盘本");
  lines.push("");
  if (wrongs.length === 0) {
    lines.push("_暂无错题记录。_");
    lines.push("");
  } else {
    const grouped = new Map<string, WrongQuestionRow[]>();
    for (const item of wrongs) {
      const key = `${item.paperTitle} (${item.paperId})`;
      const list = grouped.get(key) ?? [];
      list.push(item);
      grouped.set(key, list);
    }

    for (const [paperLabel, items] of grouped.entries()) {
      lines.push(`### ${paperLabel}`);
      lines.push("");
      for (const w of items) {
        const badge = w.status === "resolved" ? "✅ 已改对" : "❗ 待攻克";
        lines.push(`- **第 ${w.questionNumber} 题** [${badge}] · ${w.unitTitle}`);
        lines.push(`  - 题干：${w.promptSnapshot}`);
        lines.push(
          `  - 作答对比：我的答案 \`${w.userAnswer}\` → 正确答案 \`${w.correctAnswer}\`（累计错 ${w.wrongCount} 次）`
        );
        if (w.note.trim()) {
          lines.push(`  - 个人笔记：${w.note.trim()}`);
        }
      }
      lines.push("");
    }
  }

  // Section 2: Vocabulary Book
  lines.push("## 二、生词本");
  lines.push("");
  if (vocabs.length === 0) {
    lines.push("_暂无生词记录。_");
    lines.push("");
  } else {
    const resolvedVocabs = vocabs.map((v) => {
      let resolvedPhonetic = v.phonetic.trim();
      if (!resolvedPhonetic) {
        const norm = normalizeWord(v.word);
        if (norm) {
          for (const candidate of wordCandidates(norm)) {
            const hit = cachedPhonetics.get(candidate);
            if (hit) {
              resolvedPhonetic = hit;
              break;
            }
          }
        }
      }
      return { ...v, resolvedPhonetic };
    });

    const hasAnyPhonetic = resolvedVocabs.some(
      (v) => v.resolvedPhonetic.length > 0
    );

    if (hasAnyPhonetic) {
      lines.push("| 单词 | 音标 | 释义 | 原文例句 | 笔记 | 状态 |");
      lines.push("| :--- | :--- | :--- | :--- | :--- | :--- |");
      for (const v of resolvedVocabs) {
        lines.push(
          `| **${escapePipe(v.word)}** | ${escapePipe(v.resolvedPhonetic || "-")} | ${escapePipe(v.meaning)} | ${escapePipe(v.contextSentence || "-")} | ${escapePipe(v.note || "-")} | ${v.mastered ? "已掌握" : "复习中"} |`
        );
      }
    } else {
      lines.push("| 单词 | 释义 | 原文例句 | 笔记 | 状态 |");
      lines.push("| :--- | :--- | :--- | :--- | :--- |");
      for (const v of resolvedVocabs) {
        lines.push(
          `| **${escapePipe(v.word)}** | ${escapePipe(v.meaning)} | ${escapePipe(v.contextSentence || "-")} | ${escapePipe(v.note || "-")} | ${v.mastered ? "已掌握" : "复习中"} |`
        );
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export async function GET(req: Request) {
  const identity = await peekIdentity(req);
  const dateStr = new Date().toISOString().slice(0, 10);

  let wrongs: WrongQuestionRow[] = [];
  let vocabs: VocabEntryRow[] = [];
  const cachedPhonetics = new Map<string, string>();

  if (identity) {
    const db = await ensureDbReady();
    [wrongs, vocabs] = await Promise.all([
      db
        .select()
        .from(wrongQuestions)
        .where(eq(wrongQuestions.userId, identity.userId))
        .orderBy(desc(wrongQuestions.updatedAt)),
      db
        .select()
        .from(vocabEntries)
        .where(eq(vocabEntries.userId, identity.userId))
        .orderBy(desc(vocabEntries.updatedAt)),
    ]);

    const missingPhoneticKeys = new Set<string>();
    for (const v of vocabs) {
      if (v.phonetic.trim()) continue;
      const norm = normalizeWord(v.word);
      if (!norm) continue;
      for (const candidate of wordCandidates(norm)) {
        missingPhoneticKeys.add(candidate);
      }
    }

    if (missingPhoneticKeys.size > 0) {
      const keys = Array.from(missingPhoneticKeys);
      const chunkSize = 200;
      for (let i = 0; i < keys.length; i += chunkSize) {
        const rows = await db
          .select({ word: dictCache.word, phonetic: dictCache.phonetic })
          .from(dictCache)
          .where(inArray(dictCache.word, keys.slice(i, i + chunkSize)));
        for (const row of rows) {
          if (row.phonetic.trim()) {
            cachedPhonetics.set(row.word, row.phonetic.trim());
          }
        }
      }
    }
  }

  const markdown = buildMarkdownExport({
    wrongs,
    vocabs,
    cachedPhonetics,
    dateStr,
  });

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="cet4-review-${dateStr}.md"`,
      "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL,
    },
  });
}
