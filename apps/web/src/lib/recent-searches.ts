export interface RecentSearch {
  course: string;
  subjects: string[];
  timestamp: number;
}

const KEY = "gtu-recent-searches-v1";
const MAX_RECENT = 5;

export function loadRecentSearches(): RecentSearch[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function saveRecentSearch(course: string, subjects: string[]): RecentSearch[] {
  const current = loadRecentSearches();
  const sig = `${course}:${subjects.join(",")}`;
  const filtered = current.filter((item) => `${item.course}:${item.subjects.join(",")}` !== sig);
  const next: RecentSearch[] = [
    { course, subjects, timestamp: Date.now() },
    ...filtered,
  ].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ignore
  }
}
