export type PaperFormat =
  | "SYLLABUS"
  | "SINGLE"
  | "MERGED_SUMMER"
  | "MERGED_WINTER"
  | "MERGED_ALL";

export interface DownloadFileItem {
  filename: string;
  format: PaperFormat;
  course: string;
  subject: string;
  session?: string;
  apiPath?: string;
  sizeBytes?: number;
  sources?: string[];
  detail?: string;
}

export interface ArchivePaper {
  session: string;
  sizeBytes?: number;
}

export interface DownloadProgressState {
  status: "idle" | "loading" | "success" | "error";
  pendingCount: number;
  files: DownloadFileItem[];
  failed: string[];
  processingTime: string;
  error: string | null;
}
