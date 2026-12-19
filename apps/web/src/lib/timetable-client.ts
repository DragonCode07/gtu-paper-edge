import type {
  TimetableApiErrorBody,
  TimetableExamsResponse,
  TimetableSearchResponse,
  TimetableSemestersResponse,
} from "../types/timetable.types";
import { apiBalancer } from "./api-balancer";

async function getJson<T extends { ok: true }>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const res = await apiBalancer.fetch(path, {
    signal,
    headers: { Accept: "application/json" },
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const errBody = body as TimetableApiErrorBody | null;
  if (!res.ok || !body || (body as { ok?: unknown }).ok !== true) {
    throw new Error(
      errBody?.error ?? `Request failed (${res.status}). Retry.`,
    );
  }
  return body as T;
}

export function fetchTimetableExams(
  signal?: AbortSignal,
): Promise<TimetableExamsResponse> {
  return getJson<TimetableExamsResponse>("/api/timetable/exams", signal);
}

export function fetchTimetableSemesters(
  exam: string,
  season: string,
  signal?: AbortSignal,
): Promise<TimetableSemestersResponse> {
  const q = new URLSearchParams({ exam, season });
  return getJson<TimetableSemestersResponse>(
    `/api/timetable/semesters?${q.toString()}`,
    signal,
  );
}

export function fetchTimetableSearch(
  exam: string,
  semester: string,
  season: string,
  signal?: AbortSignal,
): Promise<TimetableSearchResponse> {
  const q = new URLSearchParams({ exam, semester, season });
  return getJson<TimetableSearchResponse>(
    `/api/timetable/search?${q.toString()}`,
    signal,
  );
}
