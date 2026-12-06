import crypto from "node:crypto";
import type { Paper } from "@/lib/schema/paper";

function normalizeValue(value: unknown): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const out: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      out[key] = normalizeValue(record[key]);
    }
    return out;
  }
  return value;
}

/**
 * Produces a deterministic canonical JSON string covering all pedagogical fields
 * under `paper.parts`, while ignoring presentation metadata (`description`, `tags`,
 * `published`, etc.).
 */
export function canonicalizePaperForHash(paper: Paper): string {
  const parts = paper.parts;

  const payload = {
    writing: parts.writing
      ? {
          id: parts.writing.id,
          title: parts.writing.title,
          directions: parts.writing.directions,
          topicType: parts.writing.topicType ?? null,
          timeLimitMinutes: parts.writing.timeLimitMinutes,
          minWords: parts.writing.minWords,
          maxWords: parts.writing.maxWords,
          outlinePoints: parts.writing.outlinePoints ?? null,
          modelEssay:
            parts.writing.modelEssay?.map((p) => ({
              id: p.id,
              label: p.label ?? null,
              sentences: p.sentences.map((s) => ({
                id: s.id,
                en: s.en,
                zh: s.zh ?? null,
                speaker: s.speaker ?? null,
              })),
            })) ?? null,
        }
      : null,
    listening: parts.listening
      ? {
          title: parts.listening.title,
          timeLimitMinutes: parts.listening.timeLimitMinutes,
          audioFile: parts.listening.audioFile ?? null,
          units: parts.listening.units.map((u) => ({
            id: u.id,
            section: u.section,
            sectionLabel: u.sectionLabel,
            title: u.title,
            directions: u.directions ?? null,
            audioFile: u.audioFile ?? null,
            audioStartMs: u.audioStartMs ?? null,
            audioEndMs: u.audioEndMs ?? null,
            transcript: u.transcript.map((p) => ({
              id: p.id,
              label: p.label ?? null,
              sentences: p.sentences.map((s) => ({
                id: s.id,
                en: s.en,
                zh: s.zh ?? null,
                speaker: s.speaker ?? null,
                startMs: s.startMs ?? null,
                endMs: s.endMs ?? null,
              })),
            })),
            questions: u.questions.map((q) => ({
              id: q.id,
              number: q.number,
              prompt: q.prompt ?? null,
              promptZh: q.promptZh ?? null,
              options:
                q.options?.map((o) => ({
                  key: o.key,
                  text: o.text,
                  zh: o.zh ?? null,
                })) ?? null,
              answer: q.answer,
              evidenceSentenceIds: q.evidenceSentenceIds ?? null,
              explanation: q.explanation ?? null,
              scoreWeight: q.scoreWeight ?? null,
            })),
          })),
        }
      : null,
    reading: parts.reading
      ? {
          title: parts.reading.title,
          timeLimitMinutes: parts.reading.timeLimitMinutes,
          units: parts.reading.units.map((u) => ({
            id: u.id,
            type: u.type,
            sectionLabel: u.sectionLabel,
            title: u.title,
            directions: u.directions ?? null,
            wordBank:
              u.type === "banked_cloze"
                ? u.wordBank.map((w) => ({
                    key: w.key,
                    text: w.text,
                    zh: w.zh ?? null,
                  }))
                : null,
            paragraphs: u.paragraphs.map((p) => ({
              id: p.id,
              label: p.label ?? null,
              sentences: p.sentences.map((s) => ({
                id: s.id,
                en: s.en,
                zh: s.zh ?? null,
                speaker: s.speaker ?? null,
              })),
            })),
            questions: u.questions.map((q) => ({
              id: q.id,
              number: q.number,
              prompt: q.prompt ?? null,
              promptZh: q.promptZh ?? null,
              options:
                q.options?.map((o) => ({
                  key: o.key,
                  text: o.text,
                  zh: o.zh ?? null,
                })) ?? null,
              answer: q.answer,
              evidenceSentenceIds: q.evidenceSentenceIds ?? null,
              explanation: q.explanation ?? null,
              scoreWeight: q.scoreWeight ?? null,
            })),
          })),
        }
      : null,
    translation: parts.translation
      ? {
          id: parts.translation.id,
          title: parts.translation.title,
          directions: parts.translation.directions,
          topicTag: parts.translation.topicTag ?? null,
          timeLimitMinutes: parts.translation.timeLimitMinutes,
          sourceZh: parts.translation.sourceZh,
          referenceEn: parts.translation.referenceEn ?? null,
          sentenceBreakdown:
            parts.translation.sentenceBreakdown?.map((sb) => ({
              id: sb.id,
              zh: sb.zh,
              refEn: sb.refEn,
              notes: sb.notes ?? null,
            })) ?? null,
        }
      : null,
  };

  return JSON.stringify(normalizeValue(payload));
}

export function computePaperContentHash(paper: Paper): string {
  const canonical = canonicalizePaperForHash(paper);
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}
