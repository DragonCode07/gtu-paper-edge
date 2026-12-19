// SSRF-safe GTU reference, session and upstream URL helpers.

import { DOWNLOAD_CONFIG } from "../config/download.config";
import { COURSES, SUBJECT_CODE_PATTERN } from "../constants/courses";

export const SESSION_PATTERN = /^[SW]20\d{2}$/;
export const SYLLABUS = "SYLLABUS";

export interface PaperRef {
  course: string;
  subject: string;
  session: string;
}

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parsePaperRef(
  rawCourse: string,
  rawSubject: string,
  rawSession: string,
): PaperRef | null {
  const dc = safeDecode(rawCourse);
  const ds = safeDecode(rawSubject);
  const dses = safeDecode(rawSession);
  if (dc === null || ds === null || dses === null) return null;

  const course = dc.trim().toUpperCase();
  const subject = ds.trim().toUpperCase();
  const session = dses
    .trim()
    .toUpperCase()
    .replace(/\.PDF$/, "");

  if (!(COURSES as readonly string[]).includes(course)) return null;
  if (!SUBJECT_CODE_PATTERN.test(subject)) return null;
  if (session !== SYLLABUS && !SESSION_PATTERN.test(session)) return null;

  return { course, subject, session };
}

export function upstreamUrl(ref: PaperRef): string {
  if (ref.session === SYLLABUS) {
    return `${DOWNLOAD_CONFIG.syllabusBaseUrl}/${ref.subject}.pdf`;
  }
  return `${DOWNLOAD_CONFIG.archiveBaseUrl}/file/${ref.session}/${ref.course}/${ref.subject}.pdf`;
}

export function outputFilename(ref: PaperRef): string {
  return `${ref.course}_${ref.subject}_${ref.session}.pdf`;
}
