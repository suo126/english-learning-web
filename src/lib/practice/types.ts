export interface UnitAttemptRecord {
  id: string;
  scope: string;
  mode: string;
  answersJson: string;
  objectiveCorrect: number;
  objectiveTotal: number;
  estimatedScore: number | null;
  submittedAt: string;
}

export interface ReadingWrongRecord {
  id?: number;
  questionId: string;
  unitId: string;
  status: string;
  errorTags: string[];
}
