import type {
  ListeningPart,
  ListeningUnit,
  ObjectiveQuestion,
  Paper,
  Paragraph,
  ReadingPart,
  ReadingUnit,
  Sentence,
  TranslationSection,
  WritingSection,
} from "@/lib/schema/paper";

export type PaperCompleteness =
  | "full"
  | "no_audio"
  | "partial_audio"
  | "reading_only"
  | "no_writing"
  | "skeleton";

export type MissingPaperPart =
  | "listening"
  | "audio"
  | "writing"
  | "translation";

export type PaperAudioStatus =
  | "complete"
  | "partial"
  | "missing"
  | "reading_only"
  | "disabled";

export type PaperUnitSubType =
  | "section_a"
  | "section_b"
  | "section_c"
  | "banked_cloze"
  | "long_reading"
  | "careful_reading"
  | "writing"
  | "translation";

export interface PaperUnitSummary {
  part: "listening" | "reading" | "writing" | "translation";
  subType?: PaperUnitSubType;
  unitId: string;
  label: string;
  questionCount: number;
}

export interface PaperManifestEntry {
  id: string;
  examType: "cet4" | "cet6";
  title: string;
  year: number;
  month: number;
  setNumber: number;
  difficulty: "easy" | "medium" | "hard";
  tags: string[];
  description?: string;
  counts: {
    writing: 0 | 1;
    listeningUnits: number;
    listeningQuestions: number;
    readingUnits: number;
    readingQuestions: number;
    translation: 0 | 1;
    totalObjectiveQuestions: number;
  };
  completeness: PaperCompleteness;
  missingParts: MissingPaperPart[];
  audio: {
    status: "ok" | "missing" | "disabled";
    url: string | null;
    durationSec: number | null;
  };
  audioStatus: PaperAudioStatus;
  hasAudio: boolean;
  missingAudioUnits?: number;
  unitsSummary?: PaperUnitSummary[];
  contentHash: string;
  version: string;
  hasReviews: boolean;
  published: boolean;
  hidden: boolean;
}

export interface PapersManifest {
  generatedAt: string;
  totalPapers: number;
  publishedPapers: number;
  defaultPaperId: string;
  papers: PaperManifestEntry[];
}

export type ClientSentence = Omit<Sentence, "zh"> & { zh?: string };

export type ClientParagraph = Omit<Paragraph, "sentences"> & {
  sentences: ClientSentence[];
};

export type ClientObjectiveQuestion = Omit<
  ObjectiveQuestion,
  "answer" | "explanation" | "evidenceSentenceIds"
>;

export type ClientListeningUnit = Omit<
  ListeningUnit,
  "transcript" | "questions"
> & {
  transcript: ClientParagraph[];
  questions: ClientObjectiveQuestion[];
};

export type ClientListeningPart = Omit<ListeningPart, "units"> & {
  units: ClientListeningUnit[];
};

export type ClientReadingUnit = Omit<
  ReadingUnit,
  "paragraphs" | "questions"
> & {
  paragraphs: ClientParagraph[];
  questions: ClientObjectiveQuestion[];
};

export type ClientReadingPart = Omit<ReadingPart, "units"> & {
  units: ClientReadingUnit[];
};

export type ClientWritingSection = Omit<WritingSection, "modelEssay"> & {
  modelEssay?: ClientParagraph[];
};

export type ClientTranslationSection = Omit<
  TranslationSection,
  "referenceEn" | "sentenceBreakdown"
>;

/**
 * Sanitized paper payload embedded into static RSC pages.
 * Strictly omits answers, explanations, evidenceSentenceIds, optionNotes,
 * and subjective reference models.
 */
export interface ClientPaper {
  schemaVersion: Paper["schemaVersion"];
  id: string;
  examType: Paper["examType"];
  title: string;
  year: number;
  month: number;
  setNumber: number;
  difficulty: Paper["difficulty"];
  tags: string[];
  description?: string;
  contentHash: string;
  version?: string;
  completeness: PaperCompleteness;
  missingParts: MissingPaperPart[];
  parts: {
    writing?: ClientWritingSection;
    listening?: ClientListeningPart;
    reading?: ClientReadingPart;
    translation?: ClientTranslationSection;
  };
}

export type StaticReviewSource = "human" | "upstream";

export interface ReviewParaphrasePair {
  source: string;
  option: string;
  note?: string;
}

export interface StaticQuestionReview {
  summary: string;
  steps: string[];
  optionNotes?: Record<string, string>;
  paraphrases?: ReviewParaphrasePair[];
  source: StaticReviewSource;
  reviewedAt: string;
}

export interface AnswerCheckAudioRange {
  startMs: number;
  endMs: number;
}

export interface ReviewCoverageInfo {
  reviewed: number;
  total: number;
}

export interface AnswerCheckResponse {
  isCorrect: boolean;
  correctAnswer: string;
  evidenceSentenceIds: string[];
  audioRange: AnswerCheckAudioRange | null;
  review: StaticQuestionReview | null;
  reviewCoverage?: ReviewCoverageInfo;
  fallbackExplanation?: string | null;
}
