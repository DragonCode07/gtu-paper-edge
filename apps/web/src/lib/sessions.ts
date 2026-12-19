export function chronoKey(session: string): number {
  const year = Number(session.slice(1));
  return year * 2 + (session[0] === "W" ? 1 : 0);
}

export function sortChronological(sessions: string[]): string[] {
  return [...sessions].sort((a, b) => chronoKey(a) - chronoKey(b));
}

export function sortNewestFirst(sessions: string[]): string[] {
  return [...sessions].sort((a, b) => chronoKey(b) - chronoKey(a));
}
