// Multi-backend API pool configuration.
// To add more Cloudflare Workers API replicas for load balancing, either:
// 1. Set VITE_API_BACKENDS="https://gtu-paper-api.xyzsubdomain.workers.dev,https://gtu-paper-api-2.xyzsubdomain.workers.dev"
// 2. Or add additional backend URLs live from the "API Pool" button in the navbar.

export const DEFAULT_API_BACKENDS: readonly string[] = [
  "https://gtu-paper-api.xyzsubdomain.workers.dev",
];

export const CUSTOM_BACKENDS_STORAGE_KEY = "gtu-custom-api-backends-v1";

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

  let fromStorage: string[] = [];
  if (typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem(CUSTOM_BACKENDS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          fromStorage = parsed
            .map((entry) => (typeof entry === "string" ? normalizeBackendUrl(entry) : null))
            .filter((entry): entry is string => entry !== null);
        }
      }
    } catch {
      // Ignore corrupt storage
    }
  }

  const base = fromEnv.length > 0 ? fromEnv : [...DEFAULT_API_BACKENDS];
  return [...new Set([...base, ...fromStorage])];
}
