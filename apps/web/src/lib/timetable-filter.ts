import type { SubjectRecord } from "../types/timetable.types";

export interface TimetableFilterState {
  query: string;
  queryTerms?: string[];
  branch: string;
  selectedCodes: string[];
}

export interface SubjectSummary {
  code: string;
  name: string;
}

export interface TimetableConflict {
  key: string;
  date: string;
  day: string;
  time: string;
  codes: string[];
}

export const ALL_BRANCHES = "all";

export function deriveBranches(records: SubjectRecord[]): string[] {
  const seen = new Set<string>();
  for (const r of records) {
    const b = r.branchCode.trim();
    if (b) seen.add(b);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function deriveSubjects(records: SubjectRecord[]): SubjectSummary[] {
  const byCode = new Map<string, SubjectSummary>();
  for (const r of records) {
    const code = r.subjectCode.trim();
    if (code && !byCode.has(code))
      byCode.set(code, { code, name: r.subjectName.trim() });
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

function normalizeBranchCode(code: string): string {
  return code.trim().replace(/^0+/, "") || "0";
}

export function filterRecords(
  records: SubjectRecord[],
  state: TimetableFilterState,
): SubjectRecord[] {
  const queryTerms = [
    ...new Set(
      [...(state.queryTerms ?? []), state.query]
        .map((term) => term.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
  const hasQuery = queryTerms.length > 0;
  let selected: Set<string> | null = null;
  if (state.selectedCodes.length > 0) {
    const present = new Set<string>();
    for (const record of records) present.add(record.subjectCode.toUpperCase());
    selected = new Set<string>();
    for (const rawCode of state.selectedCodes) {
      const code = rawCode.trim().toUpperCase();
      if (present.has(code)) selected.add(code);
    }
  }
  const filterByBranch = state.branch !== ALL_BRANCHES;
  const branchCode = filterByBranch ? normalizeBranchCode(state.branch) : "";
  const seen = new Set<string>();
  const filtered: SubjectRecord[] = [];
  for (const record of records) {
    if (filterByBranch && normalizeBranchCode(record.branchCode) !== branchCode)
      continue;
    if ((selected !== null && selected.size > 0) || hasQuery) {
      const code = record.subjectCode.toUpperCase();
      let matched = selected?.has(code) === true;
      if (!matched && hasQuery) {
        const name = record.subjectName.toUpperCase();
        for (const term of queryTerms) {
          if (code === term || code.includes(term) || name.includes(term)) {
            matched = true;
            break;
          }
        }
      }
      if (!matched) continue;
    }
    if (seen.has(record.subjectCode)) continue;
    seen.add(record.subjectCode);
    filtered.push(record);
  }
  return filtered;
}
export function findConflicts(records: SubjectRecord[]): TimetableConflict[] {
  const groups = new Map<string, SubjectRecord[]>();
  for (const r of records) {
    if (
      !Number.isFinite(r.sortTimestamp) ||
      r.sortTimestamp === Number.MAX_SAFE_INTEGER
    )
      continue;
    const time = r.examTime.trim().toUpperCase().replace(/\s+/g, " ");
    if (!time || !r.dayOfWeek.trim() || !r.formattedDate.trim()) continue;
    const key = `${r.sortTimestamp}|${r.formattedDate}|${r.dayOfWeek}|${time}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const conflicts: TimetableConflict[] = [];
  for (const [key, list] of groups) {
    const codes = [...new Set(list.map((r) => r.subjectCode))];
    if (codes.length > 1) {
      const first = list[0];
      if (first) {
        conflicts.push({
          key,
          date: first.formattedDate,
          day: first.dayOfWeek,
          time: first.examTime,
          codes,
        });
      }
    }
  }
  return conflicts.sort((a, b) => a.key.localeCompare(b.key));
}

// Preview records have already been deduplicated by subject code.
export function previewClashGroups(
  records: SubjectRecord[],
  hasSelection: boolean,
) {
  const groups = new Map<string, number>();
  if (hasSelection) {
    findConflicts(records).forEach(({ codes }, index) => {
      for (const code of codes) groups.set(code, index + 1);
    });
  }
  return groups;
}

export function daysUntilExam(
  record: SubjectRecord,
  now: Date = new Date(),
): number | null {
  if (
    !Number.isFinite(record.sortTimestamp) ||
    record.sortTimestamp === Number.MAX_SAFE_INTEGER
  )
    return null;
  const exam = new Date(record.sortTimestamp);
  const examDay = new Date(
    exam.getUTCFullYear(),
    exam.getUTCMonth(),
    exam.getUTCDate(),
  );
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((examDay.getTime() - today.getTime()) / 86_400_000);
}

export function formatCountdown(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 1) return `in ${days} days`;
  if (days === -1) return "Yesterday";
  return `${-days} days ago`;
}
