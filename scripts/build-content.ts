import fs from "node:fs";
import path from "node:path";
import { computePaperContentHash } from "../src/lib/papers/hash";
import type {
  ClientListeningPart,
  ClientListeningUnit,
  ClientObjectiveQuestion,
  ClientPaper,
  ClientParagraph,
  ClientReadingPart,
  ClientReadingUnit,
  ClientTranslationSection,
  ClientWritingSection,
  MissingPaperPart,
  PaperCompleteness,
  PaperManifestEntry,
  PapersManifest,
} from "../src/lib/papers/types";
import {
  PaperSchema,
  resolveUnitAudioFile,
  type ListeningPart,
  type ObjectiveQuestion,
  type Paper,
  type Paragraph,
  type ReadingPart,
  type TranslationSection,
  type WritingSection,
} from "../src/lib/schema/paper";

const ROOT = process.cwd();
const PAPERS_DIR = path.join(ROOT, "content", "papers");
const REVIEWS_DIR = path.join(ROOT, "content", "reviews");
const AUDIO_MANIFEST_PATH = path.join(ROOT, "content", "audio-manifest.json");
const GENERATED_DIR = path.join(ROOT, "src", "generated");
const SESSIONS_DIR = path.join(GENERATED_DIR, "sessions");
const MANIFEST_OUT_PATH = path.join(GENERATED_DIR, "papers-manifest.json");

const SAFE_ID_RE = /^[a-z0-9-]+$/;

const FORBIDDEN_CLIENT_KEYS = new Set([
  "answer",
  "explanation",
  "evidenceSentenceIds",
  "optionNotes",
  "correctAnswer",
  "answerKey",
  "modelEssay",
  "referenceEn",
  "sentenceBreakdown",
]);

interface AudioManifestItem {
  key?: string;
  url?: string;
  bytes?: number;
  sha256?: string;
  durationSec?: number;
  faststart?: boolean;
}

type AudioManifestMap = Record<string, AudioManifestItem>;

function loadAudioManifest(): AudioManifestMap {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) return {};
  try {
    const raw = JSON.parse(
      fs.readFileSync(AUDIO_MANIFEST_PATH, "utf8").replace(/^\uFEFF/, "")
    ) as Record<string, unknown>;
    if (raw && typeof raw === "object") {
      if (raw.papers && typeof raw.papers === "object") {
        return raw.papers as AudioManifestMap;
      }
      return raw as AudioManifestMap;
    }
  } catch (err) {
    console.warn("[build-content] Failed to parse audio-manifest.json:", err);
  }
  return {};
}

function sanitizeParagraphs(paragraphs: Paragraph[]): ClientParagraph[] {
  return paragraphs.map((p) => ({
    id: p.id,
    ...(p.label ? { label: p.label } : {}),
    sentences: p.sentences.map((s) => ({
      id: s.id,
      en: s.en,
      ...(s.speaker ? { speaker: s.speaker } : {}),
      ...(s.zh ? { zh: s.zh } : {}),
      ...(s.startMs !== undefined ? { startMs: s.startMs } : {}),
      ...(s.endMs !== undefined ? { endMs: s.endMs } : {}),
    })),
  }));
}

function sanitizeObjectiveQuestion(
  q: ObjectiveQuestion
): ClientObjectiveQuestion {
  return {
    id: q.id,
    number: q.number,
    ...(q.prompt ? { prompt: q.prompt } : {}),
    ...(q.promptZh ? { promptZh: q.promptZh } : {}),
    ...(q.options
      ? {
          options: q.options.map((o) => ({
            key: o.key,
            text: o.text,
            ...(o.zh ? { zh: o.zh } : {}),
          })),
        }
      : {}),
    ...(q.scoreWeight !== undefined ? { scoreWeight: q.scoreWeight } : {}),
  };
}

function sanitizeWriting(w: WritingSection): ClientWritingSection {
  return {
    id: w.id,
    title: w.title,
    directions: w.directions,
    ...(w.topicType ? { topicType: w.topicType } : {}),
    timeLimitMinutes: w.timeLimitMinutes,
    minWords: w.minWords,
    maxWords: w.maxWords,
    ...(w.outlinePoints ? { outlinePoints: [...w.outlinePoints] } : {}),
  };
}

function sanitizeListening(l: ListeningPart): ClientListeningPart {
  const units: ClientListeningUnit[] = l.units.map((u) => ({
    id: u.id,
    section: u.section,
    sectionLabel: u.sectionLabel,
    title: u.title,
    ...(u.directions ? { directions: u.directions } : {}),
    ...(u.audioFile ? { audioFile: u.audioFile } : {}),
    ...(u.audioStartMs !== undefined ? { audioStartMs: u.audioStartMs } : {}),
    ...(u.audioEndMs !== undefined ? { audioEndMs: u.audioEndMs } : {}),
    transcript: sanitizeParagraphs(u.transcript),
    questions: u.questions.map(sanitizeObjectiveQuestion),
  }));
  return {
    title: l.title,
    timeLimitMinutes: l.timeLimitMinutes,
    ...(l.audioFile ? { audioFile: l.audioFile } : {}),
    units,
  };
}

function sanitizeReading(r: ReadingPart): ClientReadingPart {
  const units: ClientReadingUnit[] = r.units.map((u) => {
    const base = {
      id: u.id,
      type: u.type,
      sectionLabel: u.sectionLabel,
      title: u.title,
      ...(u.directions ? { directions: u.directions } : {}),
      paragraphs: sanitizeParagraphs(u.paragraphs),
      questions: u.questions.map(sanitizeObjectiveQuestion),
    };
    if (u.type === "banked_cloze") {
      return {
        ...base,
        type: "banked_cloze" as const,
        wordBank: u.wordBank.map((w) => ({
          key: w.key,
          text: w.text,
          ...(w.zh ? { zh: w.zh } : {}),
        })),
      };
    }
    return base as ClientReadingUnit;
  });

  return {
    title: r.title,
    timeLimitMinutes: r.timeLimitMinutes,
    units,
  };
}

function sanitizeTranslation(t: TranslationSection): ClientTranslationSection {
  return {
    id: t.id,
    title: t.title,
    directions: t.directions,
    ...(t.topicTag ? { topicTag: t.topicTag } : {}),
    timeLimitMinutes: t.timeLimitMinutes,
    sourceZh: t.sourceZh,
  };
}

function assertNoForbiddenKeys(node: unknown, currentPath: string): void {
  if (node === null || node === undefined || typeof node !== "object") {
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, idx) =>
      assertNoForbiddenKeys(item, `${currentPath}[${idx}]`)
    );
    return;
  }
  const record = node as Record<string, unknown>;
  for (const [key, val] of Object.entries(record)) {
    const nextPath = currentPath ? `${currentPath}.${key}` : key;
    if (FORBIDDEN_CLIENT_KEYS.has(key)) {
      throw new Error(
        `[build-content] Security check failed: forbidden key "${key}" leaked at ${nextPath}`
      );
    }
    assertNoForbiddenKeys(val, nextPath);
  }
}

function computeCompletenessAndAudio(
  paper: Paper,
  paperDir: string,
  audioManifestEntry: AudioManifestItem | undefined
): {
  completeness: PaperCompleteness;
  missingParts: MissingPaperPart[];
  audio: PaperManifestEntry["audio"];
} {
  const listeningUnits = paper.parts.listening?.units ?? [];
  const readingUnits = paper.parts.reading?.units ?? [];
  const hasWriting = Boolean(paper.parts.writing);
  const hasTranslation = Boolean(paper.parts.translation);
  const audioDisabled = process.env.AUDIO_ENABLED?.trim() === "false";
  const audioBaseUrl = process.env.AUDIO_BASE_URL?.trim().replace(/\/+$/, "");

  const missingParts: MissingPaperPart[] = [];
  if (listeningUnits.length === 0) missingParts.push("listening");
  if (!hasWriting) missingParts.push("writing");
  if (!hasTranslation) missingParts.push("translation");

  // Resolve audio availability from audio-manifest.json or local files
  let mountedUnits = 0;
  let resolvedUrl: string | null = null;
  let durationSec: number | null =
    typeof audioManifestEntry?.durationSec === "number"
      ? audioManifestEntry.durationSec
      : null;

  if (listeningUnits.length > 0) {
    if (audioManifestEntry?.key || audioManifestEntry?.url) {
      mountedUnits = listeningUnits.length;
      if (!audioDisabled) {
        resolvedUrl =
          audioManifestEntry.url ||
          (audioBaseUrl && audioManifestEntry.key
            ? `${audioBaseUrl}/${audioManifestEntry.key.replace(/^\/+/, "")}`
            : null);
      }
    } else {
      for (const u of listeningUnits) {
        const rel = resolveUnitAudioFile(u, paper.parts.listening);
        if (
          rel &&
          !rel.includes("..") &&
          !path.isAbsolute(rel) &&
          !rel.includes("\\")
        ) {
          const target = path.resolve(paperDir, rel);
          if (target.startsWith(paperDir) && fs.existsSync(target)) {
            mountedUnits += 1;
            if (!resolvedUrl && !audioDisabled) {
              resolvedUrl = audioBaseUrl
                ? `${audioBaseUrl}/cet4/${paper.id}/${rel}`
                : `/api/papers/${encodeURIComponent(paper.id)}/audio?file=${encodeURIComponent(rel)}`;
            }
          }
        }
      }
    }
  }

  if (listeningUnits.length > 0 && mountedUnits === 0) {
    missingParts.push("audio");
  }

  let audioStatus: "ok" | "missing" | "disabled" = "missing";
  if (listeningUnits.length === 0 || mountedUnits === 0) {
    audioStatus = "missing";
    resolvedUrl = null;
  } else if (audioDisabled) {
    audioStatus = "disabled";
    resolvedUrl = null;
  } else {
    audioStatus = "ok";
  }

  // Priority order: skeleton > reading_only > no_audio > partial_audio > no_writing > full
  let completeness: PaperCompleteness = "full";
  if (readingUnits.length === 0 && listeningUnits.length === 0) {
    completeness = "skeleton";
  } else if (listeningUnits.length === 0) {
    completeness = "reading_only";
  } else if (mountedUnits === 0) {
    completeness = "no_audio";
  } else if (mountedUnits < listeningUnits.length) {
    completeness = "partial_audio";
  } else if (!hasWriting || !hasTranslation) {
    completeness = "no_writing";
  } else {
    completeness = "full";
  }

  return {
    completeness,
    missingParts,
    audio: {
      status: audioStatus,
      url: resolvedUrl,
      durationSec,
    },
  };
}

function main() {
  if (!fs.existsSync(PAPERS_DIR)) {
    throw new Error(`[build-content] Papers directory not found: ${PAPERS_DIR}`);
  }

  fs.rmSync(GENERATED_DIR, { recursive: true, force: true });
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });

  const audioManifest = loadAudioManifest();
  const entries = fs.readdirSync(PAPERS_DIR, { withFileTypes: true });
  const manifestEntries: PaperManifestEntry[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;

    const paperDir = path.resolve(PAPERS_DIR, entry.name);
    const jsonPath = path.join(paperDir, "paper.json");
    if (!fs.existsSync(jsonPath)) continue;

    const raw = JSON.parse(
      fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, "")
    ) as Record<string, unknown>;

    const parsed = PaperSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `[build-content] Invalid paper.json for "${entry.name}": ${JSON.stringify(parsed.error.issues)}`
      );
    }

    const paper = parsed.data;
    const published = raw.published !== false;
    const hidden = !published;
    const contentHash = computePaperContentHash(paper);

    const reviewPath = path.join(REVIEWS_DIR, `${paper.id}.json`);
    let hasReviews = false;
    if (fs.existsSync(reviewPath)) {
      hasReviews = true;
      try {
        const reviewJson = JSON.parse(
          fs.readFileSync(reviewPath, "utf8").replace(/^\uFEFF/, "")
        ) as { contentHash?: string };
        if (
          reviewJson.contentHash &&
          reviewJson.contentHash !== contentHash
        ) {
          console.warn(
            `[build-content] Warning: review contentHash mismatch for "${paper.id}" (review=${reviewJson.contentHash}, paper=${contentHash})`
          );
        }
      } catch (err) {
        console.warn(
          `[build-content] Warning: failed to parse review file ${reviewPath}:`,
          err
        );
      }
    }

    const listeningUnits = paper.parts.listening?.units ?? [];
    const readingUnits = paper.parts.reading?.units ?? [];
    const listeningQuestions = listeningUnits.reduce(
      (sum, u) => sum + u.questions.length,
      0
    );
    const readingQuestions = readingUnits.reduce(
      (sum, u) => sum + u.questions.length,
      0
    );

    const { completeness, missingParts, audio } = computeCompletenessAndAudio(
      paper,
      paperDir,
      audioManifest[paper.id]
    );

    const manifestEntry: PaperManifestEntry = {
      id: paper.id,
      examType: paper.examType,
      title: paper.title,
      year: paper.year,
      month: paper.month,
      setNumber: paper.setNumber,
      difficulty: paper.difficulty,
      tags: paper.tags,
      ...(paper.description ? { description: paper.description } : {}),
      counts: {
        writing: paper.parts.writing ? 1 : 0,
        listeningUnits: listeningUnits.length,
        listeningQuestions,
        readingUnits: readingUnits.length,
        readingQuestions,
        translation: paper.parts.translation ? 1 : 0,
        totalObjectiveQuestions: listeningQuestions + readingQuestions,
      },
      completeness,
      missingParts,
      audio,
      contentHash,
      hasReviews,
      published,
      hidden,
    };

    manifestEntries.push(manifestEntry);

    if (published) {
      const clientPaper: ClientPaper = {
        schemaVersion: paper.schemaVersion,
        id: paper.id,
        examType: paper.examType,
        title: paper.title,
        year: paper.year,
        month: paper.month,
        setNumber: paper.setNumber,
        difficulty: paper.difficulty,
        tags: paper.tags,
        ...(paper.description ? { description: paper.description } : {}),
        contentHash,
        completeness,
        missingParts,
        parts: {
          ...(paper.parts.writing
            ? { writing: sanitizeWriting(paper.parts.writing) }
            : {}),
          ...(paper.parts.listening
            ? { listening: sanitizeListening(paper.parts.listening) }
            : {}),
          ...(paper.parts.reading
            ? { reading: sanitizeReading(paper.parts.reading) }
            : {}),
          ...(paper.parts.translation
            ? { translation: sanitizeTranslation(paper.parts.translation) }
            : {}),
        },
      };

      assertNoForbiddenKeys(clientPaper, paper.id);

      const sessionOutPath = path.join(SESSIONS_DIR, `${paper.id}.json`);
      fs.writeFileSync(
        sessionOutPath,
        `${JSON.stringify(clientPaper, null, 2)}\n`,
        "utf8"
      );
    }
  }

  manifestEntries.sort((a, b) => {
    const aSample = a.id === "sample-cet4" ? 1 : 0;
    const bSample = b.id === "sample-cet4" ? 1 : 0;
    if (aSample !== bSample) return aSample - bSample;
    if (b.year !== a.year) return b.year - a.year;
    if (b.month !== a.month) return b.month - a.month;
    return a.setNumber - b.setNumber;
  });

  const visibleEntries = manifestEntries.filter((p) => p.published && !p.hidden);
  const defaultPaperId = visibleEntries[0]?.id ?? "sample-cet4";

  const manifest: PapersManifest = {
    generatedAt: new Date().toISOString(),
    totalPapers: manifestEntries.length,
    publishedPapers: visibleEntries.length,
    defaultPaperId,
    papers: manifestEntries,
  };

  fs.writeFileSync(
    MANIFEST_OUT_PATH,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );

  console.log(
    `[build-content] Generated manifest (${visibleEntries.length}/${manifestEntries.length} published) and ${visibleEntries.length} sanitized session papers.`
  );
}

main();
