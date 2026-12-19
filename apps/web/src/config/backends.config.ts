// Internal multi-backend API pool configuration (developer-managed, not public UI).
// To add more Cloudflare Workers API replicas for load balancing, add URLs to
// DEFAULT_API_BACKENDS below or set comma-separated VITE_API_BACKENDS at build time:
//   VITE_API_BACKENDS="https://gtu-paper-api.xyzsubdomain.workers.dev,https://gtu-paper-api-2.xyzsubdomain.workers.dev"

export const DEFAULT_API_BACKENDS: readonly string[] = [
  "https://gtu-paper-api.xyzsubdomain.workers.dev",
];

export function normalizeBackendUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function resolveConfiguredBackends(): string[] {
  const envRaw =
    typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BACKENDS
      ? String(import.meta.env.VITE_API_BACKENDS)
      : "";

  const fromEnv = envRaw
    .split(",")
    .map((entry) => normalizeBackendUrl(entry))
    .filter((entry): entry is string => entry !== null);

  const base = fromEnv.length > 0 ? fromEnv : [...DEFAULT_API_BACKENDS];
  return [...new Set(base)];
}
