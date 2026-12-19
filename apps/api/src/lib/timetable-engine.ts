// Server-side GTU timetable client (Cloudflare Worker only).
// The legacy timetable portal is an ASP.NET WebForms page: exams and
// semesters come from postbacks, and the result grid is an HTML table.
// This module replays that flow server-side with a small, dependency-free
// HTML parser (no Cheerio needed on Workers) and keeps all session state
// (hidden fields + cookies) inside a single Worker invocation, so the
// browser never sees or carries ASP.NET state.

import { TIMETABLE_CONFIG } from "../config/timetable.config";
import type { SelectOption, SubjectRecord } from "../types/timetable.types";

export class TimetableUpstreamError extends Error {
  readonly status: 400 | 502 | 504;
  constructor(message: string, status: 400 | 502 | 504 = 502) {
    super(message);
    this.status = status;
  }
}

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};
const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const ALPHA_DATE_RE = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/;
const DMY_DATE_RE = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/;

export function parseGtuDate(dateStr: string): {
  formattedDate: string;
  dayOfWeek: string;
  sortTimestamp: number;
} {
  const raw = dateStr.trim();
  if (!raw) {
    return {
      formattedDate: "",
      dayOfWeek: "Unknown",
      sortTimestamp: Number.MAX_SAFE_INTEGER,
    };
  }
  let day = 0;
  let mon = -1;
  let year = 0;
  const alphaMatch = raw.match(ALPHA_DATE_RE);
  if (alphaMatch) {
    day = Number.parseInt(alphaMatch[1] ?? "", 10);
    mon = MONTHS[(alphaMatch[2] ?? "").toLowerCase()] ?? -1;
    year = Number.parseInt(alphaMatch[3] ?? "", 10);
  }
  if (mon === -1) {
    const dmyMatch = raw.match(DMY_DATE_RE);
    if (dmyMatch) {
      day = Number.parseInt(dmyMatch[1] ?? "", 10);
      mon = Number.parseInt(dmyMatch[2] ?? "", 10) - 1;
      year = Number.parseInt(dmyMatch[3] ?? "", 10);
    }
  }
  if (mon >= 0 && day > 0 && year > 0) {
    const utc = new Date(Date.UTC(year, mon, day));
    // Reject overflow dates such as 31/02/2026 (Date.UTC would roll over).
    if (
      utc.getUTCFullYear() === year &&
      utc.getUTCMonth() === mon &&
      utc.getUTCDate() === day
    ) {
      const dd = String(day).padStart(2, "0");
      const mm = String(mon + 1).padStart(2, "0");
      return {
        formattedDate: `${dd}/${mm}/${year}`,
        dayOfWeek: DAYS[utc.getUTCDay()] ?? "Unknown",
        sortTimestamp: utc.getTime(),
      };
    }
  }
  return {
    formattedDate: raw,
    dayOfWeek: "Unknown",
    sortTimestamp: Number.MAX_SAFE_INTEGER,
  };
}

export function normalizeGtuTime(timeStr: string): string {
  return timeStr
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\bTO\b/gi, "to")
    .replace(/\b0(\d:\d{2})/g, "$1");
}

// --- Tiny HTML helpers (accuracy-focused, zero dependencies) ---------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "(c)",
  reg: "(r)",
  trade: "(tm)",
  hellip: "...",
  mdash: "-",
  ndash: "-",
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

export function decodeHtmlEntities(text: string): string {
  if (text.indexOf("&") === -1 || text.indexOf(";") === -1) return text;
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (whole, ent: string) => {
      if (ent.startsWith("#x") || ent.startsWith("#X")) {
        const code = Number.parseInt(ent.slice(2), 16);
        return code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      if (ent.startsWith("#")) {
        const code = Number.parseInt(ent.slice(1), 10);
        return code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return NAMED_ENTITIES[ent.toLowerCase()] ?? whole;
    },
  );
}

const WS_ANOMALY_RE = /[^\S ]| {2,}/;

function stripTags(html: string): string {
  if (html.indexOf("<") === -1) {
    if (html.indexOf("&") === -1) {
      const trimmed = html.trim();
      return WS_ANOMALY_RE.test(trimmed)
        ? trimmed.replace(/\s+/g, " ")
        : trimmed;
    }
    const decoded = decodeHtmlEntities(html);
    const trimmed = decoded.trim();
    return WS_ANOMALY_RE.test(trimmed) ? trimmed.replace(/\s+/g, " ") : trimmed;
  }
  const withoutBlocks = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ");
  return decodeHtmlEntities(withoutBlocks.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const ATTR_RES = new Map<string, RegExp>();
function getAttribute(tagHtml: string, attr: string): string | undefined {
  let re = ATTR_RES.get(attr);
  if (!re) {
    re = new RegExp(`${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
    ATTR_RES.set(attr, re);
  }
  const m = tagHtml.match(re);
  if (!m) return undefined;
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? "");
}

export function parseHiddenInputs(html: string): Record<string, string> {
  const hidden: Record<string, string> = {};
  for (const match of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    const type = getAttribute(tag, "type")?.toLowerCase();
    if (type !== "hidden") continue;
    const name = getAttribute(tag, "name");
    if (name) hidden[name] = getAttribute(tag, "value") ?? "";
  }
  return hidden;
}

function findSessionHtml(html: string): string {
  return (
    findElementInnerHtml(
      html,
      "table",
      (tag) => getAttribute(tag, "id") === "rbtn1",
    ) ?? html
  );
}

function parseDefaultSeason(sessionHtml: string): string {
  let defaultSeason = "";
  for (const match of sessionHtml.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    if (
      getAttribute(tag, "name") !== "rbtn1" ||
      getAttribute(tag, "type")?.toLowerCase() !== "radio"
    )
      continue;
    const value = getAttribute(tag, "value")?.trim();
    if (!value) continue;
    const attributes = tag.replace(/"[^"]*"|'[^']*'/g, '""');
    if (/\schecked(?=[\s=/>])/i.test(attributes)) defaultSeason = value;
  }
  return defaultSeason;
}

export function parseTimetableSessions(html: string): {
  sessions: SelectOption[];
  defaultSeason: string;
} {
  const sessionHtml = findSessionHtml(html);
  const labels = new Map<string, string>();
  for (const match of html.matchAll(
    /(<label\b[^>]*>)([\s\S]*?)<\/label\s*>/gi,
  )) {
    const id = getAttribute(match[1] ?? "", "for");
    if (id) labels.set(id, stripTags(match[2] ?? ""));
  }
  const sessions: SelectOption[] = [];
  let defaultSeason = "";
  for (const match of sessionHtml.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    if (
      getAttribute(tag, "name") !== "rbtn1" ||
      getAttribute(tag, "type")?.toLowerCase() !== "radio"
    )
      continue;
    const value = getAttribute(tag, "value")?.trim();
    if (!value) continue;
    const year = /^([WS])(\d{2})$/i.exec(value);
    const fallback = year ? `${year[1]?.toUpperCase()}20${year[2]}` : value;
    const label = labels.get(getAttribute(tag, "id") ?? "") || fallback;
    sessions.push({ value, label });
    const attributes = tag.replace(/"[^"]*"|'[^']*'/g, '""');
    if (/\schecked(?=[\s=/>])/i.test(attributes)) defaultSeason = value;
  }
  return { sessions, defaultSeason };
}

function findElementInnerHtml(
  html: string,
  tagName: string,
  predicate: (openTag: string) => boolean,
): string | null {
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  for (const match of html.matchAll(openRe)) {
    if (!predicate(match[0])) continue;
    const start = (match.index ?? 0) + match[0].length;
    const closeRe = new RegExp(`</${tagName}\\s*>`, "gi");
    closeRe.lastIndex = start;
    const close = closeRe.exec(html);
    return close ? html.slice(start, close.index) : html.slice(start);
  }
  return null;
}

export function parseSelectOptions(
  html: string,
  selectId: string,
): SelectOption[] {
  const inner = findElementInnerHtml(
    html,
    "select",
    (tag) => getAttribute(tag, "id") === selectId,
  );
  if (inner === null) return [];
  const options: SelectOption[] = [];
  for (const match of inner.matchAll(
    /(<option\b[^>]*>)([\s\S]*?)(?=<\/option\s*>|<option\b|$)/gi,
  )) {
    const value = (getAttribute(match[1] ?? "", "value") ?? "").trim();
    const label = stripTags(match[2] ?? "");
    if (value && value !== "--Select--" && label)
      options.push({ value, label });
  }
  return options;
}

function isTagWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function isJsWhitespaceCode(code: number): boolean {
  if (code <= 32) return code === 32 || (code >= 9 && code <= 13);
  return (
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

// Find the next "<tag" (ASCII case-insensitive) followed by a word boundary,
// matching the semantics of /<tag\b/gi within [from, limit).
function findOpenTag(
  html: string,
  tagLower: string,
  from: number,
  limit: number,
): number {
  const tagLen = tagLower.length;
  let i = from;
  while (i < limit) {
    const lt = html.indexOf("<", i);
    if (lt === -1 || lt + 1 + tagLen > limit) return -1;
    let ok = true;
    for (let j = 0; j < tagLen; j++) {
      if ((html.charCodeAt(lt + 1 + j) | 32) !== tagLower.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok && !isTagWordChar(html.charCodeAt(lt + 1 + tagLen))) return lt;
    i = lt + 1;
  }
  return -1;
}

// Find the next "</tag\s*>" (ASCII case-insensitive) within [from, limit).
function findCloseTag(
  html: string,
  tagLower: string,
  from: number,
  limit: number,
  out: { start: number; after: number },
): boolean {
  const tagLen = tagLower.length;
  let i = from;
  while (i < limit) {
    const lt = html.indexOf("</", i);
    if (lt === -1 || lt + 2 + tagLen > limit) return false;
    let ok = true;
    for (let j = 0; j < tagLen; j++) {
      if ((html.charCodeAt(lt + 2 + j) | 32) !== tagLower.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) {
      let p = lt + 2 + tagLen;
      while (p < limit && isJsWhitespaceCode(html.charCodeAt(p))) p++;
      if (p < limit && html.charCodeAt(p) === 62) {
        out.start = lt;
        out.after = p + 1;
        return true;
      }
    }
    i = lt + 2;
  }
  return false;
}

export function parseTimetableRows(html: string): SubjectRecord[] | null {
  const tableInner = findElementInnerHtml(
    html,
    "table",
    (tag) => getAttribute(tag, "id") === "grddata",
  );
  if (tableInner === null) return null;
  const records: SubjectRecord[] = [];
  const cellTextCache = new Map<string, string>();
  const dateCache = new Map<
    string,
    { formattedDate: string; dayOfWeek: string; sortTimestamp: number }
  >();
  const timeCache = new Map<string, string>();
  const close = { start: 0, after: 0 };
  const tableLen = tableInner.length;
  let pos = 0;
  while (pos < tableLen) {
    const trStart = findOpenTag(tableInner, "tr", pos, tableLen);
    if (trStart === -1) break;
    const trOpenEnd = tableInner.indexOf(">", trStart + 3);
    if (trOpenEnd === -1) break;
    const rowStart = trOpenEnd + 1;
    if (!findCloseTag(tableInner, "tr", rowStart, tableLen, close)) {
      pos = trStart + 3;
      continue;
    }
    const rowEnd = close.start;
    const nextPos = close.after;

    const cells: string[] = [];
    let cellPos = rowStart;
    while (cellPos < rowEnd) {
      const tdStart = findOpenTag(tableInner, "td", cellPos, rowEnd);
      if (tdStart === -1) break;
      const tdOpenEnd = tableInner.indexOf(">", tdStart + 3);
      if (tdOpenEnd === -1 || tdOpenEnd >= rowEnd) {
        cellPos = tdStart + 3;
        continue;
      }
      const contentStart = tdOpenEnd + 1;
      if (!findCloseTag(tableInner, "td", contentStart, rowEnd, close)) {
        cellPos = tdStart + 3;
        continue;
      }
      const raw = tableInner.slice(contentStart, close.start);
      cellPos = close.after;
      let text = cellTextCache.get(raw);
      if (text === undefined) {
        text = stripTags(raw);
        cellTextCache.set(raw, text);
      }
      cells.push(text);
    }
    pos = nextPos;
    if (cells.length < 10) continue;
    const rawDate = cells[4] ?? "";
    let dateInfo = dateCache.get(rawDate);
    if (dateInfo === undefined) {
      dateInfo = parseGtuDate(rawDate);
      dateCache.set(rawDate, dateInfo);
    }
    const rawTime = cells[5] ?? "";
    let examTime = timeCache.get(rawTime);
    if (examTime === undefined) {
      examTime = normalizeGtuTime(rawTime);
      timeCache.set(rawTime, examTime);
    }
    records.push({
      semester: cells[0] ?? "",
      branchCode: cells[1] ?? "",
      subjectCode: cells[2] ?? "",
      subjectName: cells[3] ?? "",
      rawDate,
      formattedDate: dateInfo.formattedDate,
      sortTimestamp: dateInfo.sortTimestamp,
      dayOfWeek: dateInfo.dayOfWeek,
      examTime,
      oldDate: cells[6] ?? "",
      oldTime: cells[7] ?? "",
      examMode: cells[8] ?? "",
      qpMarks: cells[9] ?? "",
    });
  }
  records.sort(
    (a, b) =>
      a.sortTimestamp - b.sortTimestamp ||
      (a.subjectCode < b.subjectCode
        ? -1
        : a.subjectCode > b.subjectCode
          ? 1
          : 0),
  );
  return records;
}

export function extractCookies(res: Response, prevCookies = ""): string {
  const cookieMap = new Map<string, string>();
  if (prevCookies) {
    for (const pair of prevCookies.split(";")) {
      const trimmed = pair.trim();
      const eq = trimmed.indexOf("=");
      if (eq > 0)
        cookieMap.set(
          trimmed.slice(0, eq).trim(),
          trimmed.slice(eq + 1).trim(),
        );
    }
  }
  const headersAny = res.headers as unknown as {
    getSetCookie?: () => string[];
  };
  const setCookies =
    typeof headersAny.getSetCookie === "function"
      ? headersAny.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie") as string]
        : [];
  for (const raw of setCookies) {
    const firstPart = raw.split(";")[0] ?? "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      cookieMap.set(
        firstPart.slice(0, eqIdx).trim(),
        firstPart.slice(eqIdx + 1).trim(),
      );
    }
  }
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

// --- GTU portal flow --------------------------------------------------------

const PORTAL_HEADERS: Record<string, string> = {
  "User-Agent": TIMETABLE_CONFIG.userAgent,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: TIMETABLE_CONFIG.portalUrl,
  Origin: "https://timetable.gtu.ac.in",
  "Cache-Control": "no-cache",
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface TimetableStageTiming {
  stage: "init" | "semester" | "search";
  durationMs: number;
  firstByteMs?: number;
  contentLength?: number;
  status?: number;
}

async function fetchGtu(
  stage: TimetableStageTiming["stage"],
  timings: TimetableStageTiming[],
  init: RequestInit,
  timeoutMs: number,
  clientSignal?: AbortSignal,
  attempts: number = TIMETABLE_CONFIG.maxAttempts,
): Promise<{ html: string; response: Response }> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (clientSignal?.aborted)
      throw clientSignal.reason instanceof Error
        ? clientSignal.reason
        : new Error("Aborted");
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = clientSignal
      ? AbortSignal.any([clientSignal, timeoutSignal])
      : timeoutSignal;
    const startedAt = Date.now();
    const timing: TimetableStageTiming = { stage, durationMs: 0 };
    try {
      const res = await fetch(TIMETABLE_CONFIG.portalUrl, {
        ...init,
        signal,
        redirect: "follow",
      });
      timing.status = res.status;
      timing.firstByteMs = Date.now() - startedAt;
      const length = Number(res.headers.get("content-length"));
      if (length > 0) timing.contentLength = length;
      if (res.status >= 500 && attempt + 1 < attempts) {
        await res.body?.cancel().catch(() => undefined);
        await delay(TIMETABLE_CONFIG.retryDelayMs);
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return { html: "", response: res };
      }
      return { html: await res.text(), response: res };
    } catch (err) {
      lastError = err;
      if (clientSignal?.aborted)
        throw err instanceof Error ? err : new Error("Aborted");
      if (attempt + 1 < attempts) {
        await delay(TIMETABLE_CONFIG.retryDelayMs * (attempt + 1));
      }
    } finally {
      timing.durationMs = Date.now() - startedAt;
      timings.push(timing);
    }
  }
  const label =
    stage === "init"
      ? "session list"
      : stage === "semester"
        ? "semester list"
        : "timetable";
  const timeout =
    lastError instanceof Error && lastError.name === "TimeoutError";
  throw new TimetableUpstreamError(
    timeout
      ? `GTU timed out while loading the ${label}. Please retry.`
      : `Could not reach GTU while loading the ${label}. Please retry.`,
    timeout ? 504 : 502,
  );
}

interface PortalPage {
  html: string;
  hidden: Record<string, string>;
  sessions: SelectOption[];
  defaultSeason: string;
  cookies: string;
}

function toPortalPage(html: string, cookies: string): PortalPage {
  return {
    html,
    hidden: parseHiddenInputs(html),
    ...parseTimetableSessions(html),
    cookies,
  };
}

async function fetchInitialPage(
  timings: TimetableStageTiming[],
  clientSignal?: AbortSignal,
): Promise<PortalPage> {
  const { html, response } = await fetchGtu(
    "init",
    timings,
    { method: "GET", headers: PORTAL_HEADERS },
    TIMETABLE_CONFIG.initTimeoutMs,
    clientSignal,
  );
  if (!response.ok)
    throw new TimetableUpstreamError(
      `GTU portal returned HTTP ${response.status}. Please retry.`,
    );
  return toPortalPage(html, extractCookies(response));
}

async function postback(
  page: PortalPage,
  fields: Record<string, string>,
  stage: "semester" | "search",
  timings: TimetableStageTiming[],
  clientSignal?: AbortSignal,
) {
  const body = new URLSearchParams({ ...page.hidden, ...fields });
  const headers: Record<string, string> = {
    ...PORTAL_HEADERS,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (page.cookies) headers.Cookie = page.cookies;
  const { html, response } = await fetchGtu(
    stage,
    timings,
    { method: "POST", headers, body: body.toString() },
    stage === "search"
      ? TIMETABLE_CONFIG.searchTimeoutMs
      : TIMETABLE_CONFIG.examTimeoutMs,
    clientSignal,
    stage === "search" ? TIMETABLE_CONFIG.searchAttempts : undefined,
  );
  if (!response.ok)
    throw new TimetableUpstreamError(
      `GTU ${stage} request returned HTTP ${response.status}. Please retry.`,
    );
  return { html, response };
}

async function selectPortalExam(
  exam: string,
  requestedSeason: string | undefined,
  timings: TimetableStageTiming[],
  signal?: AbortSignal,
) {
  const initial = await fetchInitialPage(timings, signal);
  const season = requestedSeason ?? initial.defaultSeason;
  if (!season || !initial.sessions.some((option) => option.value === season)) {
    throw requestedSeason
      ? new TimetableUpstreamError(
          "This exam session is no longer listed by GTU. Reload and select an available session.",
          400,
        )
      : new TimetableUpstreamError(
          "GTU did not provide a default exam session. Select a session explicitly.",
        );
  }
  const { html, response } = await postback(
    initial,
    {
      __EVENTTARGET: "ddlexam",
      __EVENTARGUMENT: "",
      __LASTFOCUS: "",
      rbtn1: season,
      ddlexam: exam,
    },
    "semester",
    timings,
    signal,
  );
  const page = toPortalPage(html, extractCookies(response, initial.cookies));
  verifyPortalSession(page.defaultSeason, season);
  return { page, season };
}

function verifyPortalSession(returnedSeason: string, season: string) {
  if (returnedSeason && returnedSeason !== season) {
    throw new TimetableUpstreamError(
      "GTU returned a different exam session. Reload and try again.",
    );
  }
}

export async function getTimetableExams(
  clientSignal?: AbortSignal,
  timings: TimetableStageTiming[] = [],
) {
  const page = await fetchInitialPage(timings, clientSignal);
  const exams = parseSelectOptions(page.html, "ddlexam");
  if (!exams.length)
    throw new TimetableUpstreamError(
      "No exam courses found on the GTU portal right now. Please retry later.",
    );
  if (!page.sessions.length) {
    throw new TimetableUpstreamError(
      "No exam sessions are listed by GTU right now.",
    );
  }
  return { exams, sessions: page.sessions, defaultSeason: page.defaultSeason };
}

export async function getTimetableSemesters(
  exam: string,
  season?: string,
  clientSignal?: AbortSignal,
  timings: TimetableStageTiming[] = [],
): Promise<{ semesters: SelectOption[] }> {
  const { page } = await selectPortalExam(exam, season, timings, clientSignal);
  const semesters = parseSelectOptions(page.html, "ddlSem");
  if (!semesters.length)
    throw new TimetableUpstreamError(
      "No semesters returned for the selected exam. Please retry.",
    );
  return { semesters };
}

export async function getTimetableRecords(
  exam: string,
  semester: string,
  requestedSeason?: string,
  clientSignal?: AbortSignal,
  timings: TimetableStageTiming[] = [],
): Promise<{ records: SubjectRecord[]; season: string }> {
  const { page: afterExam, season } = await selectPortalExam(
    exam,
    requestedSeason,
    timings,
    clientSignal,
  );
  const { html } = await postback(
    afterExam,
    {
      __EVENTTARGET: "",
      __EVENTARGUMENT: "",
      __LASTFOCUS: "",
      rbtn1: season,
      ddlexam: exam,
      ddlSem: semester,
      LinkButton1: "Search",
    },
    "search",
    timings,
    clientSignal,
  );
  verifyPortalSession(parseDefaultSeason(findSessionHtml(html)), season);
  const records = parseTimetableRows(html);
  if (records === null) {
    throw new TimetableUpstreamError(
      "GTU portal did not return a timetable for this selection. Please retry in a moment.",
    );
  }
  return { records, season };
}
