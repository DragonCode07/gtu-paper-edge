export interface SelectOption {
  value: string;
  label: string;
}

export interface SubjectRecord {
  semester: string;
  branchCode: string;
  subjectCode: string;
  subjectName: string;
  rawDate: string;
  formattedDate: string;
  sortTimestamp: number;
  dayOfWeek: string;
  examTime: string;
  oldDate: string;
  oldTime: string;
  examMode: string;
  qpMarks: string;
}

export interface TimetableExamsResponse {
  ok: true;
  exams: SelectOption[];
  sessions: SelectOption[];
  defaultSeason: string;
  cached: boolean;
  durationMs: number;
}

export interface TimetableSemestersResponse {
  ok: true;
  semesters: SelectOption[];
  cached: boolean;
  durationMs: number;
}

export interface TimetableSearchResponse {
  ok: true;
  records: SubjectRecord[];
  season: string;
  cached: boolean;
  durationMs: number;
}

export interface TimetableApiErrorBody {
  ok: false;
  error: string;
}
