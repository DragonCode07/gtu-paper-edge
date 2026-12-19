// Paper discovery, PDF fetching, merging, and browser download engine
// routed through the multi-backend load balancer.

import { DOWNLOAD_CONFIG } from "../config/download.config";
import type { ArchivePaper, DownloadFileItem } from "../types/download.types";
import { apiBalancer } from "./api-balancer";
import { outputFilename, SYLLABUS } from "./paper-ref";
import { mergePdfs } from "./pdf-merge";
import { sortChronological, sortNewestFirst } from "./sessions";

export type DiscoveryEvent =
  | { type: "start"; pendingCount: number }
  | { type: "file"; file: DownloadFileItem }
  | { type: "settled"; failed?: string }
  | { type: "done"; processingTime: string };

const pdfBytesCache = new Map<string, Promise<Uint8Array>>();

function pdfApiPath(course: string, subject: string, session: string, inline = false): string {
  const base = `/api/pdf/${encodeURIComponent(course)}/${encodeURIComponent(subject)}/${encodeURIComponent(session)}`;
  return inline ? `${base}?inline=1` : base;
}

export function getPdfViewUrl(file: DownloadFileItem): string {
  const path =
    file.apiPath ??
    pdfApiPath(file.course, file.subject, file.session ?? SYLLABUS, true);
  const inlinePath = path.includes("?") ? `${path}&inline=1` : `${path}?inline=1`;
  return apiBalancer.buildUrl(inlinePath);
}

export function getPdfDownloadUrl(file: DownloadFileItem): string {
  const path =
    file.apiPath ??
    pdfApiPath(file.course, file.subject, file.session ?? SYLLABUS, false);
  return apiBalancer.buildUrl(path);
}

export async function fetchPdfBytes(apiPath: string): Promise<Uint8Array> {
  const existing = pdfBytesCache.get(apiPath);
  if (existing) return existing;

  const task = (async () => {
    const res = await apiBalancer.fetch(apiPath);
    if (!res.ok) {
      throw new Error(`Could not download PDF (${res.status}).`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (
      buf.byteLength < 5 ||
      buf[0] !== 0x25 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x44 ||
      buf[3] !== 0x46 ||
      buf[4] !== 0x2d
    ) {
      throw new Error("Server returned a non-PDF file.");
    }
    return buf;
  })();

  pdfBytesCache.set(apiPath, task);
  task.catch(() => pdfBytesCache.delete(apiPath));
  return task;
}

export async function getFileBytes(file: DownloadFileItem): Promise<Uint8Array> {
  if (file.sources && file.sources.length > 0) {
    const buffers = await fetchConcurrently(
      file.sources,
      DOWNLOAD_CONFIG.mergeFetchConcurrency,
      (src) => fetchPdfBytes(src),
    );
    return mergePdfs(buffers);
  }
  const path =
    file.apiPath ??
    pdfApiPath(file.course, file.subject, file.session ?? SYLLABUS);
  return fetchPdfBytes(path);
}

async function fetchConcurrently<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const idx = next;
      next += 1;
      results[idx] = await worker(items[idx]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, run),
  );
  return results;
}

export function saveBytes(
  data: Uint8Array | Blob,
  filename: string,
  mimeType = "application/pdf",
): void {
  const blob =
    data instanceof Blob ? data : new Blob([data as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadSingleFile(file: DownloadFileItem): Promise<void> {
  if (file.sources && file.sources.length > 0) {
    const merged = await getFileBytes(file);
    saveBytes(merged, file.filename, "application/pdf");
    return;
  }
  const bytes = await getFileBytes(file);
  saveBytes(bytes, file.filename, "application/pdf");
}

export async function mergeSelectedFiles(
  files: DownloadFileItem[],
  course: string,
): Promise<void> {
  const buffers = await fetchConcurrently(
    files,
    DOWNLOAD_CONFIG.mergeFetchConcurrency,
    (f) => getFileBytes(f),
  );
  const merged = await mergePdfs(buffers);
  const subjects = [...new Set(files.map((f) => f.subject))];
  const filename = `GTU_${course}_${subjects.join("_")}_MERGED.pdf`;
  saveBytes(merged, filename, "application/pdf");
}

export async function discoverPapers(
  course: string,
  subjects: string[],
  onEvent: (event: DiscoveryEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const t0 = performance.now();
  onEvent({ type: "start", pendingCount: subjects.length });

  await Promise.all(
    subjects.map(async (subject) => {
      try {
        const [papersRes, syllabusRes] = await Promise.all([
          apiBalancer.fetch(
            `/api/papers/${encodeURIComponent(course)}/${encodeURIComponent(subject)}`,
            { signal, headers: { Accept: "application/json" } },
          ),
          apiBalancer
            .fetch(pdfApiPath(course, subject, SYLLABUS), {
              method: "HEAD",
              signal,
            })
            .catch(() => null),
        ]);

        let foundAny = false;

        if (syllabusRes && syllabusRes.ok) {
          const len = Number(syllabusRes.headers.get("content-length") ?? 0);
          onEvent({
            type: "file",
            file: {
              filename: outputFilename({ course, subject, session: SYLLABUS }),
              format: "SYLLABUS",
              course,
              subject,
              session: SYLLABUS,
              apiPath: pdfApiPath(course, subject, SYLLABUS),
              sizeBytes: len > 0 ? len : undefined,
              detail: "Official GTU syllabus",
            },
          });
          foundAny = true;
        }

        if (papersRes.ok) {
          const archive = (await papersRes.json()) as ArchivePaper[];
          const bySession = new Map(archive.map((p) => [p.session, p.sizeBytes]));
          const sessionsNewest = sortNewestFirst([...bySession.keys()]);
          const sessionsChrono = sortChronological([...bySession.keys()]);

          for (const session of sessionsNewest) {
            const seasonLabel = session.startsWith("S") ? "Summer" : "Winter";
            const year = session.slice(1);
            onEvent({
              type: "file",
              file: {
                filename: outputFilename({ course, subject, session }),
                format: "SINGLE",
                course,
                subject,
                session,
                apiPath: pdfApiPath(course, subject, session),
                sizeBytes: bySession.get(session),
                detail: `${seasonLabel} ${year}`,
              },
            });
            foundAny = true;
          }

          const summerSessions = sessionsChrono.filter((s) => s.startsWith("S"));
          const winterSessions = sessionsChrono.filter((s) => s.startsWith("W"));

          if (summerSessions.length >= 2) {
            onEvent({
              type: "file",
              file: {
                filename: `${course}_${subject}_SUMMER_MERGED.pdf`,
                format: "MERGED_SUMMER",
                course,
                subject,
                sources: summerSessions.map((s) => pdfApiPath(course, subject, s)),
                detail: `${summerSessions.length} Summer papers (${summerSessions[0]} to ${summerSessions.at(-1)})`,
              },
            });
          }

          if (winterSessions.length >= 2) {
            onEvent({
              type: "file",
              file: {
                filename: `${course}_${subject}_WINTER_MERGED.pdf`,
                format: "MERGED_WINTER",
                course,
                subject,
                sources: winterSessions.map((s) => pdfApiPath(course, subject, s)),
                detail: `${winterSessions.length} Winter papers (${winterSessions[0]} to ${winterSessions.at(-1)})`,
              },
            });
          }

          if (sessionsChrono.length >= 2) {
            onEvent({
              type: "file",
              file: {
                filename: `${course}_${subject}_ALL_MERGED.pdf`,
                format: "MERGED_ALL",
                course,
                subject,
                sources: sessionsChrono.map((s) => pdfApiPath(course, subject, s)),
                detail: `All ${sessionsChrono.length} papers combined`,
              },
            });
          }
        }

        onEvent({ type: "settled", failed: foundAny ? undefined : subject });
      } catch (err) {
        if (signal?.aborted) return;
        onEvent({ type: "settled", failed: subject });
      }
    }),
  );

  const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
  onEvent({ type: "done", processingTime: `${elapsed}s` });
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
