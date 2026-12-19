// Standalone Hono Cloudflare Worker API for GTU Papers, Syllabus & Timetable.
// Designed for multi-backend horizontal scaling: deploy N instances with distinct
// BACKEND_ID vars (e.g. gtu-api-primary, gtu-api-eu, gtu-api-ap) and register
// their URLs in the frontend load balancer (VITE_API_BACKENDS).

import { Hono } from "hono";
import { cors } from "hono/cors";
import { DOWNLOAD_CONFIG } from "./config/download.config";
import { TIMETABLE_CONFIG } from "./config/timetable.config";
import {
  outputFilename,
  parsePaperRef,
  SESSION_PATTERN,
  SYLLABUS,
  upstreamUrl,
} from "./lib/paper-ref";
import { checkLocalRateLimit, clientIpKey } from "./lib/rate-limit";
import {
  getTimetableExams,
  getTimetableRecords,
  getTimetableSemesters,
  type TimetableStageTiming,
  TimetableUpstreamError,
} from "./lib/timetable-engine";

export interface ApiEnv {
  DB?: D1Database;
  API_LIMITER?: RateLimit;
  BACKEND_ID?: string;
  ALLOWED_ORIGINS?: string;
}

interface ArchivePaper {
  session: string;
  sizeBytes?: number;
}

const STARTED_AT = Date.now();
const GTU_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_VISITOR_BODY_BYTES = 1_024;
const API_RATE_LIMIT_UNITS = 120;

const ARCHIVE_EDGE_TTL = 3_600;
const PAPER_PDF_EDGE_TTL = 604_800; // 7 days (past exam papers are immutable)
const SYLLABUS_PDF_EDGE_TTL = 3_600;
const NOT_FOUND_EDGE_TTL = 300;
const VISITORS_GET_EDGE_TTL = 60;
const CACHED_PDF_LENGTH = "x-gtu-pdf-length";

interface ArchivePageData {
  page: number;
  total_pages: number;
  papers: Array<{
    session: string;
    subject_code: string;
    course: string;
    file_size: number | null;
  }>;
}

function parseArchivePage(raw: unknown): { data: ArchivePageData } {
  if (!raw || typeof raw !== "object") throw new Error("Invalid archive JSON");
  const r = raw as Record<string, unknown>;
  if (r.success !== true || !r.data || typeof r.data !== "object") {
    throw new Error("GTU archive returned unsuccessful payload");
  }
  const d = r.data as Record<string, unknown>;
  if (
    typeof d.page !== "number" ||
    !Number.isInteger(d.page) ||
    typeof d.total_pages !== "number" ||
    !Number.isInteger(d.total_pages) ||
    d.total_pages < 0 ||
    d.total_pages > 10 ||
    !Array.isArray(d.papers)
  ) {
    throw new Error("Invalid archive pagination");
  }
  const papers: ArchivePageData["papers"] = [];
  for (const item of d.papers) {
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    if (
      typeof it.session === "string" &&
      SESSION_PATTERN.test(it.session) &&
      typeof it.subject_code === "string" &&
      typeof it.course === "string" &&
      (it.file_size === null || (typeof it.file_size === "number" && it.file_size >= 0))
    ) {
      papers.push({
        session: it.session,
        subject_code: it.subject_code,
        course: it.course,
        file_size: it.file_size,
      });
    }
  }
  return { data: { page: d.page, total_pages: d.total_pages, papers } };
}

function getEdgeCache(): Cache | null {
  try {
    const g = globalThis as unknown as { caches?: { default?: Cache } };
    return g.caches?.default ?? null;
  } catch {
    return null;
  }
}

function getCtx(c: { executionCtx?: ExecutionContext }): ExecutionContext | null {
  try {
    return c.executionCtx ?? null;
  } catch {
    return null;
  }
}

async function allowRequest(
  req: Request,
  env: ApiEnv,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const key = clientIpKey(req.headers, scope);
  if (env.API_LIMITER) {
    try {
      const { success } = await env.API_LIMITER.limit({
        key,
        delta: Math.max(1, Math.ceil(API_RATE_LIMIT_UNITS / limit)),
      });
      if (!success) return false;
    } catch {
      // Fall through to isolate limiter
    }
  }
  return checkLocalRateLimit(key, limit, windowMs);
}

const TEXT_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const HEX_DIGITS = "0123456789abcdef";

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    TEXT_ENCODER.encode(input),
  );
  const bytes = new Uint8Array(digest);
  let out = "";
  for (const byte of bytes) {
    out += HEX_DIGITS.charAt(byte >> 4) + HEX_DIGITS.charAt(byte & 0x0f);
  }
  return out;
}

async function readBoundedText(
  req: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return null;
  if (!req.body) return "";

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  if (chunks.length === 0) return "";
  if (chunks.length === 1) return UTF8_DECODER.decode(chunks[0]);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return UTF8_DECODER.decode(merged);
}

function isTimetableParam(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > TIMETABLE_CONFIG.maxParamLength) return null;
  if (trimmed.includes("<") || trimmed.includes(">")) return null;
  return trimmed;
}

async function fetchArchivePage(
  baseUrl: URL,
  page: number,
  signal: AbortSignal,
) {
  const url = new URL(baseUrl.toString());
  url.searchParams.set("page", String(page));
  const upstream = await fetch(url.toString(), {
    headers: { "User-Agent": GTU_USER_AGENT, Accept: "application/json" },
    redirect: "manual",
    signal,
  });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    throw new Error(`GTU archive returned ${upstream.status}`);
  }
  const { data } = parseArchivePage(await upstream.json());
  if (data.page !== page) throw new Error("Unexpected GTU archive page");
  return data;
}

const app = new Hono<{ Bindings: ApiEnv }>();

// CORS for decoupled frontend Workers & multi-backend load balancing
app.use(
  "/api/*",
  cors({
    origin: (origin, c) => {
      const configured = c.env?.ALLOWED_ORIGINS?.trim();
      if (!configured || configured === "*") return "*";
      const list = configured.split(",").map((item) => item.trim());
      return list.includes(origin) ? origin : list[0] ?? "*";
    },
    allowMethods: ["GET", "HEAD", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "X-Client-Balancer"],
    exposeHeaders: [
      "X-Backend-Id",
      "X-Response-Time",
      "Server-Timing",
      "Content-Length",
      "Content-Disposition",
    ],
    maxAge: 86_400,
  }),
);

// Backend node identity, latency header, and baseline security headers
app.use("*", async (c, next) => {
  const t0 = Date.now();
  await next();
  const backendId = c.env?.BACKEND_ID || "gtu-api-primary";
  c.header("X-Backend-Id", backendId);
  c.header("X-Response-Time", `${Date.now() - t0}ms`);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
});

app.get("/", (c) => {
  return c.json({
    service: "gtu-paper-api",
    backendId: c.env?.BACKEND_ID || "gtu-api-primary",
    framework: "hono",
    runtime: "cloudflare-workers",
    endpoints: [
      "GET /api/health",
      "GET /api/papers/:course/:subject",
      "GET|HEAD /api/pdf/:course/:subject/:session",
      "GET /api/timetable/exams",
      "GET /api/timetable/semesters?exam=&season=",
      "GET /api/timetable/search?exam=&semester=&season=",
      "GET|POST /api/visitors",
    ],
  });
});

app.get("/api/health", (c) => {
  return c.json(
    {
      status: "ok",
      backendId: c.env?.BACKEND_ID || "gtu-api-primary",
      framework: "hono",
      runtime: "cloudflare-workers",
      uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
      timestamp: new Date().toISOString(),
    },
    200,
    { "cache-control": "no-store" },
  );
});

app.get("/api/papers/:course/:subject", async (c) => {
  const ref = parsePaperRef(c.req.param("course"), c.req.param("subject"), SYLLABUS);
  if (!ref) {
    return c.json({ error: "Invalid course or subject." }, 400);
  }
  if (!(await allowRequest(c.req.raw, c.env ?? {}, "papers", 60, 60_000))) {
    return c.json({ error: "Too many requests." }, 429, { "retry-after": "60" });
  }

  const cache = getEdgeCache();
  const cacheKey = new Request(
    `https://cache.internal/api/papers/${ref.course}/${ref.subject}`,
  );
  if (cache) {
    const cached = await cache.match(cacheKey).catch(() => undefined);
    if (cached) {
      const cloned = new Response(cached.body, cached);
      cloned.headers.set("X-Backend-Id", c.env?.BACKEND_ID || "gtu-api-primary");
      return cloned;
    }
  }

  const url = new URL(`${DOWNLOAD_CONFIG.archiveBaseUrl}/search/`);
  url.search = new URLSearchParams({
    page_size: "100",
    course: ref.course,
    subject_code: ref.subject,
  }).toString();

  const signal = AbortSignal.any([
    c.req.raw.signal,
    AbortSignal.timeout(DOWNLOAD_CONFIG.lookupTimeoutMs),
  ]);
  const papers = new Map<string, ArchivePaper>();

  try {
    const firstPage = await fetchArchivePage(url, 1, signal);
    const pageData = [firstPage];
    if (firstPage.total_pages > 1) {
      const batch = new AbortController();
      const abortBatch = () => batch.abort();
      signal.addEventListener("abort", abortBatch, { once: true });
      const pageSignal = AbortSignal.any([signal, batch.signal]);
      try {
        const remaining = await Promise.all(
          Array.from({ length: firstPage.total_pages - 1 }, (_, index) =>
            fetchArchivePage(url, index + 2, pageSignal).catch((error) => {
              batch.abort();
              throw error;
            }),
          ),
        );
        pageData.push(...remaining);
      } finally {
        signal.removeEventListener("abort", abortBatch);
      }
    }

    for (const data of pageData) {
      for (const paper of data.papers) {
        if (paper.course === ref.course && paper.subject_code === ref.subject) {
          papers.set(paper.session, {
            session: paper.session,
            sizeBytes: paper.file_size ?? undefined,
          });
        }
      }
    }
  } catch {
    return c.json(
      { error: "Could not check the GTU paper archive. Retry." },
      signal.aborted ? 504 : 502,
    );
  }

  const res = c.json([...papers.values()], 200, {
    "cache-control": `public, max-age=60, s-maxage=${ARCHIVE_EDGE_TTL}, stale-while-revalidate=86400`,
  });
  const ctx = getCtx(c);
  if (cache && ctx) {
    ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => undefined));
  }
  return res;
});

async function handlePdfRequest(
  req: Request,
  env: ApiEnv,
  ctx: ExecutionContext | null,
  rawCourse: string,
  rawSubject: string,
  rawSession: string,
): Promise<Response> {
  const headOnly = req.method === "HEAD";
  if (!(await allowRequest(req, env, "pdf", 120, 60_000))) {
    return new Response(JSON.stringify({ error: "Too many requests." }), {
      status: 429,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "retry-after": "60",
      },
    });
  }
  const ref = parsePaperRef(rawCourse, rawSubject, rawSession);
  if (!ref) {
    return new Response(JSON.stringify({ error: "Invalid paper reference." }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  const inline = new URL(req.url).searchParams.get("inline") === "1";
  const cache = getEdgeCache();
  const cachePath = headOnly ? "pdf-head-v2" : "pdf";
  const cacheKey = new Request(
    `https://cache.internal/api/${cachePath}/${ref.course}/${ref.subject}/${ref.session}?inline=${inline ? "1" : "0"}`,
  );

  if (cache) {
    const cached = await cache.match(cacheKey).catch(() => undefined);
    if (cached) {
      if (!headOnly) return new Response(cached.body, cached);
      const response = new Response(null, cached);
      const length = response.headers.get(CACHED_PDF_LENGTH);
      response.headers.delete(CACHED_PDF_LENGTH);
      if (length) response.headers.set("content-length", length);
      else if (response.ok) response.headers.delete("content-length");
      return response;
    }
  }

  const signal = AbortSignal.any([
    req.signal,
    AbortSignal.timeout(
      headOnly ? DOWNLOAD_CONFIG.lookupTimeoutMs : DOWNLOAD_CONFIG.fetchTimeoutMs,
    ),
  ]);

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl(ref), {
      method: headOnly ? "HEAD" : "GET",
      headers: {
        "User-Agent": GTU_USER_AGENT,
        Accept: "application/pdf",
        "Accept-Encoding": "identity",
      },
      redirect: "manual",
      signal,
    });
  } catch {
    return new Response(
      JSON.stringify({ error: "GTU server did not respond. Retry." }),
      {
        status: signal.aborted ? 504 : 502,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }

  if (
    upstream.status === 404 ||
    (ref.session === SYLLABUS && upstream.status === 403)
  ) {
    await upstream.body?.cancel().catch(() => undefined);
    const headers = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=30, s-maxage=${NOT_FOUND_EDGE_TTL}`,
    };
    const notFoundRes = headOnly
      ? new Response(null, { status: 404, headers })
      : new Response(JSON.stringify({ error: "Paper not found on GTU." }), {
          status: 404,
          headers,
        });
    if (cache && ctx) {
      ctx.waitUntil(cache.put(cacheKey, notFoundRes.clone()).catch(() => undefined));
    }
    return notFoundRes;
  }

  if (upstream.status !== 200) {
    await upstream.body?.cancel().catch(() => undefined);
    return new Response(
      JSON.stringify({ error: `GTU error ${upstream.status}. Retry.` }),
      {
        status: 502,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }

  const edgeTtl =
    ref.session === SYLLABUS ? SYLLABUS_PDF_EDGE_TTL : PAPER_PDF_EDGE_TTL;
  const browserTtl = ref.session === SYLLABUS ? 300 : 86_400;

  const headers = new Headers({
    "content-type": "application/pdf",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${outputFilename(ref)}"`,
    "cache-control": `public, max-age=${browserTtl}, s-maxage=${edgeTtl}`,
    "x-content-type-options": "nosniff",
  });
  const len = upstream.headers.get("content-length");
  if (len && !upstream.headers.has("content-encoding")) {
    headers.set("content-length", len);
  }

  if (headOnly) {
    const ct =
      upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (ct === "application/pdf" || ct === "application/octet-stream" || ct === "") {
      const headRes = new Response(null, { status: 200, headers });
      if (cache && ctx) {
        const cacheHeaders = new Headers(headers);
        const length = cacheHeaders.get("content-length");
        if (length) {
          cacheHeaders.delete("content-length");
          cacheHeaders.set(CACHED_PDF_LENGTH, length);
        }
        ctx.waitUntil(
          cache
            .put(cacheKey, new Response(null, { headers: cacheHeaders }))
            .catch(() => undefined),
        );
      }
      return headRes;
    }
    return new Response(JSON.stringify({ error: "GTU returned a non-PDF file." }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  if (!upstream.body) {
    return new Response(JSON.stringify({ error: "GTU returned no PDF." }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  const reader = upstream.body.getReader();
  const signature = new Uint8Array(5);
  const prefixChunks: Uint8Array[] = [];
  let offset = 0;

  try {
    while (offset < signature.length) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      prefixChunks.push(value);
      const slice = value.subarray(0, signature.length - offset);
      signature.set(slice, offset);
      offset += slice.byteLength;
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return new Response(
      JSON.stringify({ error: "GTU interrupted the PDF response. Retry." }),
      {
        status: signal.aborted ? 504 : 502,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }

  if (
    signature[0] !== 0x25 ||
    signature[1] !== 0x50 ||
    signature[2] !== 0x44 ||
    signature[3] !== 0x46 ||
    signature[4] !== 0x2d
  ) {
    await reader.cancel().catch(() => undefined);
    return new Response(JSON.stringify({ error: "GTU returned a non-PDF file." }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of prefixChunks) controller.enqueue(chunk);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  const pdfRes = new Response(stream, { status: 200, headers });
  if (cache && ctx) {
    ctx.waitUntil(cache.put(cacheKey, pdfRes.clone()).catch(() => undefined));
  }
  return pdfRes;
}

app.on(["GET", "HEAD"], "/api/pdf/:course/:subject/:session", async (c) => {
  return handlePdfRequest(
    c.req.raw,
    c.env ?? {},
    getCtx(c),
    c.req.param("course"),
    c.req.param("subject"),
    c.req.param("session"),
  );
});

async function runTimetableCached(
  req: Request,
  env: ApiEnv,
  ctx: ExecutionContext | null,
  cacheKeyUrl: string,
  ttlSeconds: number,
  scope: string,
  limit: number,
  producer: (timings: TimetableStageTiming[]) => Promise<Record<string, unknown>>,
): Promise<Response> {
  if (!(await allowRequest(req, env, scope, limit, 60_000))) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: "Too many requests. Wait a minute and retry.",
      }),
      {
        status: 429,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "retry-after": "60",
        },
      },
    );
  }

  const startedAt = Date.now();
  const cache = getEdgeCache();
  const cacheKey = new Request(cacheKeyUrl);
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => undefined);
    if (hit) {
      try {
        const body = (await hit.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ ...body, cached: true, durationMs: Date.now() - startedAt }),
          {
            status: 200,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "server-timing": "cf_cache;desc=HIT",
              "cache-control": `public, max-age=0, s-maxage=${ttlSeconds}`,
            },
          },
        );
      } catch {
        // Corrupt cache entry: refetch
      }
    }
  }

  const timings: TimetableStageTiming[] = [];
  const timingHeader = () =>
    [
      "cf_cache;desc=MISS",
      ...timings.map((t) => `gtu_${t.stage};dur=${t.durationMs}`),
      `total;dur=${Date.now() - startedAt}`,
    ].join(", ");

  try {
    const data = await producer(timings);
    const res = new Response(
      JSON.stringify({
        ok: true,
        ...data,
        cached: false,
        durationMs: Date.now() - startedAt,
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "server-timing": timingHeader(),
          "cache-control": `public, max-age=0, s-maxage=${ttlSeconds}`,
        },
      },
    );
    if (cache && ctx) {
      ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => undefined));
    }
    return res;
  } catch (err) {
    if (err instanceof TimetableUpstreamError) {
      return new Response(JSON.stringify({ ok: false, error: err.message }), {
        status: err.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "server-timing": timingHeader(),
        },
      });
    }
    if (err instanceof Error && err.name === "AbortError") {
      return new Response(
        JSON.stringify({ ok: false, error: "Request cancelled. Retry." }),
        {
          status: 408,
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      );
    }
    return new Response(
      JSON.stringify({
        ok: false,
        error: "GTU portal took too long to respond. Retry.",
      }),
      {
        status: 504,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }
}

app.get("/api/timetable/exams", (c) =>
  runTimetableCached(
    c.req.raw,
    c.env ?? {},
    getCtx(c),
    "https://cache.internal/api/timetable/exams-v2",
    TIMETABLE_CONFIG.examsEdgeTtlSeconds,
    "timetable:exams",
    30,
    (timings) =>
      getTimetableExams(c.req.raw.signal, timings) as unknown as Promise<
        Record<string, unknown>
      >,
  ),
);

app.get("/api/timetable/semesters", (c) => {
  const exam = isTimetableParam(c.req.query("exam"));
  const rawSeason = c.req.query("season");
  const season = isTimetableParam(rawSeason);
  if (!exam || (rawSeason !== undefined && !season)) {
    return c.json({ ok: false, error: "Select a valid exam and session." }, 400);
  }
  return runTimetableCached(
    c.req.raw,
    c.env ?? {},
    getCtx(c),
    `https://cache.internal/api/timetable/semesters-v2?${new URLSearchParams({ exam, season: season ?? "" })}`,
    TIMETABLE_CONFIG.semestersEdgeTtlSeconds,
    "timetable:semesters",
    30,
    (timings) =>
      getTimetableSemesters(
        exam,
        season ?? undefined,
        c.req.raw.signal,
        timings,
      ) as unknown as Promise<Record<string, unknown>>,
  );
});

app.get("/api/timetable/search", (c) => {
  const exam = isTimetableParam(c.req.query("exam"));
  const semester = isTimetableParam(c.req.query("semester"));
  const rawSeason = c.req.query("season");
  const season = isTimetableParam(rawSeason);
  if (!exam || !semester || (rawSeason !== undefined && !season)) {
    return c.json(
      { ok: false, error: "Select a valid exam, semester, and session." },
      400,
    );
  }
  return runTimetableCached(
    c.req.raw,
    c.env ?? {},
    getCtx(c),
    `https://cache.internal/api/timetable/search-v2?${new URLSearchParams({ exam, semester, season: season ?? "" })}`,
    TIMETABLE_CONFIG.searchEdgeTtlSeconds,
    "timetable:search",
    20,
    (timings) =>
      getTimetableRecords(
        exam,
        semester,
        season ?? undefined,
        c.req.raw.signal,
        timings,
      ) as unknown as Promise<Record<string, unknown>>,
  );
});

app.get("/api/visitors", async (c) => {
  if (!(await allowRequest(c.req.raw, c.env ?? {}, "visitors:get", 20, 60_000))) {
    return c.json({ error: "Too many requests." }, 429, { "retry-after": "60" });
  }
  if (!c.env?.DB) return c.json({ count: 0 });

  const cache = getEdgeCache();
  const cacheKey = new Request("https://cache.internal/api/visitors");
  if (cache) {
    const cached = await cache.match(cacheKey).catch(() => undefined);
    if (cached) return new Response(cached.body, cached);
  }

  try {
    const row = await c.env.DB.prepare(
      "SELECT value FROM counters WHERE name = 'unique_visitors'",
    ).first<{ value: number }>();
    const res = c.json({ count: row?.value ?? 0 }, 200, {
      "cache-control": `public, max-age=30, s-maxage=${VISITORS_GET_EDGE_TTL}`,
    });
    const ctx = getCtx(c);
    if (cache && ctx) {
      ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => undefined));
    }
    return res;
  } catch {
    return c.json({ count: 0 });
  }
});

app.post("/api/visitors", async (c) => {
  if (!(await allowRequest(c.req.raw, c.env ?? {}, "visitors:post", 10, 60_000))) {
    return c.json({ error: "Too many requests." }, 429, { "retry-after": "60" });
  }

  const rawText = await readBoundedText(c.req.raw, MAX_VISITOR_BODY_BYTES);
  if (rawText === null) {
    return c.json({ error: "Request body too large" }, 413);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const visitorId = (parsed as { visitorId?: unknown } | null)?.visitorId;
  if (typeof visitorId !== "string" || !UUID_PATTERN.test(visitorId)) {
    return c.json({ error: "visitorId must be a UUID" }, 400);
  }

  if (!c.env?.DB) return c.json({ count: 0 });

  try {
    const hash = await sha256Hex(visitorId.toLowerCase());
    const insert = await c.env.DB.prepare(
      "INSERT OR IGNORE INTO visitors (id_hash) VALUES (?1)",
    )
      .bind(hash)
      .run();

    if ((insert.meta?.changes ?? 0) > 0) {
      const updated = await c.env.DB.prepare(
        "INSERT INTO counters (name, value) VALUES ('unique_visitors', 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value",
      ).first<{ value: number }>();
      return c.json({ count: updated?.value ?? 0 });
    }

    const row = await c.env.DB.prepare(
      "SELECT value FROM counters WHERE name = 'unique_visitors'",
    ).first<{ value: number }>();
    return c.json({ count: row?.value ?? 0 });
  } catch {
    return c.json({ count: 0 });
  }
});

app.notFound((c) => c.json({ error: "Not found." }, 404));

export default app;
