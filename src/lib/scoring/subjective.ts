import type { TranslationSection, WritingSection } from "@/lib/schema/paper";
import { extractEnglishWords } from "./word-count";

export interface SubjectiveDimensionScore {
  label: string;
  score: number;
  maxScore: number;
  comment: string;
}

export interface SubjectiveTextMetrics {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  avgSentenceLength: number;
  lexicalDiversity: number;
  connectorCount: number;
  matchedConnectors: string[];
}

export interface SubjectiveSentenceCorrection {
  original: string;
  revised: string;
  issueType: string;
  reason: string;
}

export interface SubjectiveGradeReport {
  source: "ai" | "offline";
  model?: string;
  cached?: boolean;
  score15: number;
  score106: number;
  bandLabel: string;
  summary: string;
  dimensions: SubjectiveDimensionScore[];
  strengths: string[];
  improvements: string[];
  sentenceFeedback?: SubjectiveSentenceCorrection[];
  polishedVersion?: string;
  metrics: SubjectiveTextMetrics;
  llmNote?: string;
}

const DISCOURSE_CONNECTORS = [
  "firstly",
  "secondly",
  "thirdly",
  "finally",
  "first of all",
  "in addition",
  "moreover",
  "furthermore",
  "besides",
  "however",
  "nevertheless",
  "nonetheless",
  "on the one hand",
  "on the other hand",
  "in contrast",
  "whereas",
  "although",
  "even though",
  "despite",
  "therefore",
  "consequently",
  "as a result",
  "thus",
  "hence",
  "for instance",
  "for example",
  "in conclusion",
  "to sum up",
  "all in all",
  "in short",
  "from my perspective",
  "in my opinion",
  "not only",
  "as well as",
  "meanwhile",
];

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "from",
  "as",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "they",
  "their",
  "we",
  "our",
  "you",
  "your",
  "i",
  "my",
  "can",
  "will",
  "would",
  "should",
  "could",
  "may",
  "might",
]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getCet4BandLabel(score15: number): string {
  if (score15 >= 13) return "14分档（优秀）";
  if (score15 >= 10) return "11分档（良好）";
  if (score15 >= 7) return "8分档（及格）";
  if (score15 >= 4) return "5分档（偏弱）";
  return "2分档（亟待提升）";
}

export function projectScore106(score15: number): number {
  return Math.round(((clamp(score15, 0, 15) / 15) * 106.5) * 10) / 10;
}

export function computeTextMetrics(text: string): SubjectiveTextMetrics {
  const trimmed = text.trim();
  const words = extractEnglishWords(trimmed);
  const wordCount = words.length;

  const paragraphs = trimmed
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paragraphCount = paragraphs.length;

  const sentences = trimmed
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z]/.test(s));
  const sentenceCount = Math.max(wordCount > 0 ? 1 : 0, sentences.length);

  const avgSentenceLength =
    sentenceCount > 0 ? Math.round((wordCount / sentenceCount) * 10) / 10 : 0;

  const lowerWords = words.map((w) => w.toLowerCase());
  const uniqueCount = new Set(lowerWords).size;
  const lexicalDiversity =
    wordCount > 0 ? Math.round((uniqueCount / wordCount) * 100) : 0;

  const lowerFull = trimmed.toLowerCase();
  const matchedConnectors: string[] = [];
  for (const conn of DISCOURSE_CONNECTORS) {
    const escaped = conn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "i");
    if (re.test(lowerFull)) {
      matchedConnectors.push(conn);
    }
  }

  return {
    wordCount,
    sentenceCount,
    paragraphCount,
    avgSentenceLength,
    lexicalDiversity,
    connectorCount: matchedConnectors.length,
    matchedConnectors: matchedConnectors.slice(0, 8),
  };
}

function detectBasicMechanicsIssues(text: string): string[] {
  const issues: string[] = [];
  if (/\bi\b/.test(text)) {
    issues.push("存在小写的单独第一人称代词 “i”，应统一大写为 “I”。");
  }
  const dupMatch = /\b([A-Za-z]{2,})\s+\1\b/i.exec(text);
  if (dupMatch) {
    issues.push(`检测到连续重复词 “${dupMatch[0]}”，建议检查删改。`);
  }
  const trimmed = text.trim();
  if (trimmed.length > 0 && !/[.!?。！？]["'”’]?$/.test(trimmed)) {
    issues.push("文末缺少规范句尾标点（. / ! / ?）。");
  }
  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lowerStartCount = sentences.filter((s) => /^[a-z]/.test(s)).length;
  if (lowerStartCount > 0) {
    issues.push(`有 ${lowerStartCount} 处句子首字母未大写，注意英文书写规范。`);
  }
  return issues;
}

function buildInsufficientEnglishReport(
  kind: "writing" | "translation",
  metrics: SubjectiveTextMetrics
): SubjectiveGradeReport {
  return {
    source: "offline",
    score15: 0,
    score106: 0,
    bandLabel: "0分档（有效英文不足）",
    summary: `当前内容仅检测到 ${metrics.wordCount} 个英文单词，基本不含有效英文${kind === "writing" ? "作文" : "译文"}，无法进行四级评分。`,
    dimensions: [
      {
        label: kind === "writing" ? "篇幅与结构" : "信息完整度",
        score: 0,
        maxScore: 5,
        comment: "有效英文词数不足",
      },
      {
        label: kind === "writing" ? "词汇与衔接" : "选词准确度",
        score: 0,
        maxScore: 5,
        comment: "请使用英文作答",
      },
      {
        label: kind === "writing" ? "句式与规范" : "句法与地道度",
        score: 0,
        maxScore: 5,
        comment: "至少输入完整英文句子",
      },
    ],
    strengths: [],
    improvements: [
      `请用英文撰写${kind === "writing" ? "四级作文（建议 120–180 词）" : "完整英文译文"}后再点击批改，不要提交纯中文或占位字符。`,
    ],
    metrics,
  };
}

export function analyzeWritingOffline(
  section: WritingSection,
  text: string
): SubjectiveGradeReport {
  const metrics = computeTextMetrics(text);
  if (metrics.wordCount < 5) {
    return buildInsufficientEnglishReport("writing", metrics);
  }
  const mechanicsIssues = detectBasicMechanicsIssues(text);
  const strengths: string[] = [];
  const improvements: string[] = [];

  // 1. Structure & Length (0-5)
  let structureScore = 1;
  if (metrics.wordCount >= section.minWords && metrics.wordCount <= section.maxWords + 40) {
    structureScore += 2.5;
    strengths.push(
      `词数（${metrics.wordCount} 词）落在四级推荐区间（${section.minWords}–${section.maxWords} 词），篇幅控制得当。`
    );
  } else if (metrics.wordCount >= Math.round(section.minWords * 0.75)) {
    structureScore += 1.5;
    improvements.push(
      `当前词数 ${metrics.wordCount} 词，略低于或超出推荐区间（${section.minWords}–${section.maxWords} 词），建议适当扩充论证或精简冗余。`
    );
  } else {
    improvements.push(
      `词数明显偏少（当前 ${metrics.wordCount} 词，要求至少 ${section.minWords} 词），四级作文不足字数会被明显扣分。`
    );
  }

  if (metrics.paragraphCount >= 3 && metrics.paragraphCount <= 4) {
    structureScore += 1.5;
    strengths.push(`采用 ${metrics.paragraphCount} 段式谋篇布局，符合四级“引题—论证—总结”高分结构。`);
  } else if (metrics.paragraphCount === 2) {
    structureScore += 0.8;
    improvements.push("目前为 2 段结构，建议拆分为清晰的 3 段（观点引入 + 2~3 条分论点 + 结尾总结）。");
  } else {
    improvements.push("建议避免整篇写成 1 大段或过碎段落，推荐标准 3 段式排版，提升阅卷观感。");
  }
  structureScore = Math.round(clamp(structureScore, 0, 5) * 10) / 10;

  // 2. Vocabulary & Cohesion (0-5)
  let vocabScore = 1.5;
  if (metrics.connectorCount >= 3) {
    vocabScore += 2;
    strengths.push(
      `自然使用了 ${metrics.connectorCount} 个逻辑衔接表达（如 ${metrics.matchedConnectors.slice(0, 4).join(" / ")}），行文连贯。`
    );
  } else if (metrics.connectorCount >= 1) {
    vocabScore += 1;
    improvements.push(
      "逻辑衔接词略少，可适当补充 First of all / Moreover / However / In conclusion 等增强段落推进感。"
    );
  } else {
    improvements.push("缺少显性逻辑衔接词，建议在分论点与转折/总结句前加入恰当的连接词。");
  }

  if (metrics.lexicalDiversity >= 58) {
    vocabScore += 1.5;
    strengths.push(`词汇丰富度达 ${metrics.lexicalDiversity}%，用词重复率控制较好。`);
  } else if (metrics.lexicalDiversity >= 45) {
    vocabScore += 0.8;
  } else {
    improvements.push(`词汇重复率偏高（丰富度 ${metrics.lexicalDiversity}%），尝试对高频动词/形容词做同义替换。`);
  }
  vocabScore = Math.round(clamp(vocabScore, 0, 5) * 10) / 10;

  // 3. Sentence Variety & Mechanics (0-5)
  let syntaxScore = 2;
  if (metrics.avgSentenceLength >= 13 && metrics.avgSentenceLength <= 24) {
    syntaxScore += 2;
    strengths.push(`平均句长 ${metrics.avgSentenceLength} 词，长短句搭配较为自然。`);
  } else if (metrics.avgSentenceLength > 24) {
    syntaxScore += 1;
    improvements.push(`平均句长偏长（${metrics.avgSentenceLength} 词/句），警惕长难句出现标点粘连（run-on sentences）或主谓失配。`);
  } else {
    syntaxScore += 0.8;
    improvements.push(`平均句长偏短（${metrics.avgSentenceLength} 词/句），建议适当合并简单句，穿插定语从句或非谓语结构。`);
  }

  if (mechanicsIssues.length === 0) {
    syntaxScore += 1;
    strengths.push("基础英文大小写与句尾标点规范，无明显低级拼写重复失误。");
  } else {
    syntaxScore -= Math.min(1.5, mechanicsIssues.length * 0.6);
    improvements.push(...mechanicsIssues);
  }
  syntaxScore = Math.round(clamp(syntaxScore, 0, 5) * 10) / 10;

  const rawTotal = structureScore + vocabScore + syntaxScore;
  const lengthCap =
    metrics.wordCount < Math.round(section.minWords * 0.75) ? 9 : 14;
  const score15 = clamp(Math.round(rawTotal), 1, lengthCap); // Cap under-length essays at 9; cap offline estimate at 14

  if (strengths.length === 0) {
    strengths.push("已完成基本起草，可先对照右侧要点完善段落结构后再复评。");
  }

  return {
    source: "offline",
    score15,
    score106: projectScore106(score15),
    bandLabel: getCet4BandLabel(score15),
    summary: `本地四级规则诊断完成：当前词数 ${metrics.wordCount} 词、${metrics.paragraphCount} 段、${metrics.sentenceCount} 句，预估落在 ${getCet4BandLabel(score15)}。`,
    dimensions: [
      {
        label: "篇幅与结构",
        score: structureScore,
        maxScore: 5,
        comment: `${metrics.wordCount} 词 / ${metrics.paragraphCount} 段`,
      },
      {
        label: "词汇与衔接",
        score: vocabScore,
        maxScore: 5,
        comment: `丰富度 ${metrics.lexicalDiversity}% · 衔接词 ${metrics.connectorCount} 处`,
      },
      {
        label: "句式与规范",
        score: syntaxScore,
        maxScore: 5,
        comment: `平均句长 ${metrics.avgSentenceLength} 词 · 规范问题 ${mechanicsIssues.length} 处`,
      },
    ],
    strengths,
    improvements,
    metrics,
  };
}

export function analyzeTranslationOffline(
  section: TranslationSection,
  text: string
): SubjectiveGradeReport {
  const metrics = computeTextMetrics(text);
  if (metrics.wordCount < 5) {
    return buildInsufficientEnglishReport("translation", metrics);
  }
  const mechanicsIssues = detectBasicMechanicsIssues(text);
  const strengths: string[] = [];
  const improvements: string[] = [];

  const zhChars = section.sourceZh.replace(/\s+/g, "").length;
  const zhSentences = Math.max(
    1,
    section.sourceZh.split(/[。！？]/).filter((s) => s.trim().length > 0).length
  );
  const expectedMinWords = Math.max(40, Math.round(zhChars * 0.45));
  const expectedMaxWords = Math.max(95, Math.round(zhChars * 1.15));

  // 1. Completeness & Length Fidelity (0-5)
  let fidelityScore = 1.5;
  if (metrics.wordCount >= expectedMinWords && metrics.wordCount <= expectedMaxWords) {
    fidelityScore += 2.2;
    strengths.push(
      `译文篇幅（${metrics.wordCount} 词）与中文原段信息量（${zhChars} 字）比例协调。`
    );
  } else if (metrics.wordCount < expectedMinWords) {
    fidelityScore += 0.5;
    improvements.push(
      `译文明显偏短（${metrics.wordCount} 词，参考范围约 ${expectedMinWords}–${expectedMaxWords} 词），请检查是否有漏译分句或细节。`
    );
  } else {
    fidelityScore += 1.5;
    improvements.push("译文略显冗长，可检查是否存在重复解释，尽量用精准实词和从句压缩表达。");
  }

  if (Math.abs(metrics.sentenceCount - zhSentences) <= 2) {
    fidelityScore += 1.3;
    strengths.push(`断句节奏（${metrics.sentenceCount} 句）与中文原段（${zhSentences} 句）基本对齐。`);
  } else {
    improvements.push(
      `中文原段约 ${zhSentences} 句，当前英文为 ${metrics.sentenceCount} 句，注意合理断句或使用非谓语/从句重组。`
    );
  }
  fidelityScore = Math.round(clamp(fidelityScore, 0, 5) * 10) / 10;

  // 2. Key Vocabulary Coverage / Lexical Richness (0-5)
  let vocabScore = 1.8;
  if (section.referenceEn) {
    const refContentWords = new Set(
      (section.referenceEn.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(
        (w) => !STOP_WORDS.has(w)
      )
    );
    const userWords = new Set(
      (text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(
        (w) => !STOP_WORDS.has(w)
      )
    );
    let overlap = 0;
    for (const w of refContentWords) {
      if (userWords.has(w)) overlap += 1;
    }
    const ratio =
      refContentWords.size > 0 ? Math.round((overlap / refContentWords.size) * 100) : 0;
    if (ratio >= 32) {
      vocabScore += 2.7;
      strengths.push(`与参考译文的核心实词重合度较高（约 ${ratio}%），关键词抓得较准。`);
    } else if (ratio >= 18) {
      vocabScore += 1.7;
      strengths.push(`核心词覆盖尚可（约 ${ratio}%），可对照右侧参考译文学习更地道的四级高频搭配。`);
    } else {
      vocabScore += 0.6;
      improvements.push("与参考译文核心实词重合度偏低，建议核对专有名词与核心动词翻译是否准确。");
    }
  } else {
    if (metrics.lexicalDiversity >= 60) {
      vocabScore += 2.2;
      strengths.push(`译文词汇丰富度达 ${metrics.lexicalDiversity}%，用词较准确凝练。`);
    } else {
      vocabScore += 1.0;
      improvements.push("可尝试升级常见直译词汇（如用 promote / witness / feature 替代简单高频词）。");
    }
  }
  vocabScore = Math.round(clamp(vocabScore, 0, 5) * 10) / 10;

  // 3. Syntax & Mechanics (0-5)
  let syntaxScore = 2;
  const hasSubordination = /\b(which|that|where|who|whose|although|while|since|with|making|bringing|featuring)\b/i.test(
    text
  );
  if (hasSubordination) {
    syntaxScore += 2;
    strengths.push("译文中运用了定语/状语从句或非谓语衔接，句式符合英文表达习惯。");
  } else {
    syntaxScore += 0.6;
    improvements.push("多为简单短句直译，建议尝试用 which/that 从句、with 复合结构或分词短语整合中文流水句。");
  }

  if (mechanicsIssues.length === 0) {
    syntaxScore += 1;
  } else {
    syntaxScore -= Math.min(1.5, mechanicsIssues.length * 0.6);
    improvements.push(...mechanicsIssues);
  }
  syntaxScore = Math.round(clamp(syntaxScore, 0, 5) * 10) / 10;

  const transLengthCap =
    metrics.wordCount < Math.round(expectedMinWords * 0.65) ? 9 : 14;
  const score15 = clamp(
    Math.round(fidelityScore + vocabScore + syntaxScore),
    1,
    transLengthCap
  );
  if (strengths.length === 0) {
    strengths.push("已完成基础翻译起草，可对照参考译文逐句打磨时态与搭配。");
  }

  return {
    source: "offline",
    score15,
    score106: projectScore106(score15),
    bandLabel: getCet4BandLabel(score15),
    summary: `本地四级翻译规则诊断完成：译文 ${metrics.wordCount} 词、${metrics.sentenceCount} 句，预估落在 ${getCet4BandLabel(score15)}。`,
    dimensions: [
      {
        label: "信息完整度",
        score: fidelityScore,
        maxScore: 5,
        comment: `${metrics.wordCount} 词 · ${metrics.sentenceCount} 句（原文 ${zhSentences} 句）`,
      },
      {
        label: "选词准确度",
        score: vocabScore,
        maxScore: 5,
        comment: `词汇丰富度 ${metrics.lexicalDiversity}%`,
      },
      {
        label: "句法与地道度",
        score: syntaxScore,
        maxScore: 5,
        comment: hasSubordination ? "含从句/非谓语结构" : "以简单句为主",
      },
    ],
    strengths,
    improvements,
    metrics,
  };
}
