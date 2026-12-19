import type { SubjectRecord } from "../types/timetable.types";
import type {
  TimetableExportDoc,
  TimetableExportRow,
  TimetableFontSize,
} from "./timetable-export-core";

export type { TimetableExportDoc, TimetableExportRow, TimetableFontSize };

export function buildExportRows(
  records: SubjectRecord[],
): TimetableExportRow[] {
  return records.map((r, index) => ({
    sr: index + 1,
    date: r.formattedDate,
    day: r.dayOfWeek,
    time: r.examTime,
    subject: `${r.subjectName} (${r.subjectCode})`,
  }));
}

function cleanPart(value: string): string {
  return value
    .replace(/[^\w-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function buildTimetableFilename(
  examLabel: string,
  semesterLabel: string,
  extension: "pdf" | "docx",
): string {
  const parts = [cleanPart(examLabel), cleanPart(semesterLabel)].filter(
    Boolean,
  );
  const stem =
    parts.length > 0 ? `GTU_Timetable_${parts.join("_")}` : "GTU_Timetable";
  return `${stem}.${extension}`;
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const EXPORT_MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export async function exportTimetablePdf(
  doc: TimetableExportDoc,
  filename: string,
): Promise<void> {
  const { buildTimetablePdfBytes } = await import("./timetable-export-core");
  const bytes = await buildTimetablePdfBytes(doc);
  saveBlob(new Blob([bytes], { type: EXPORT_MIME_TYPES.pdf }), filename);
}

export async function exportTimetableDocx(
  doc: TimetableExportDoc,
  filename: string,
): Promise<void> {
  const { buildTimetableDocxBytes } = await import("./timetable-export-core");
  const bytes = await buildTimetableDocxBytes(doc);
  saveBlob(new Blob([bytes], { type: EXPORT_MIME_TYPES.docx }), filename);
}
