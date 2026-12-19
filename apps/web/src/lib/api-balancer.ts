// Client-side multi-backend load balancer with EWMA latency routing,
// round-robin tie-breaking, 30s circuit-breaker cooldown, and automatic failover.

import {
  CUSTOM_BACKENDS_STORAGE_KEY,
  DEFAULT_API_BACKENDS,
  normalizeBackendUrl,
  resolveConfiguredBackends,
} from "../config/backends.config";

export interface BackendNodeState {
  url: string;
  backendId: string;
  isDefault: boolean;
  healthy: boolean;
  ewmaMs: number | null;
  requests: number;
  failures: number;
  cooldownUntil: number;
  lastCheckedAt: number | null;
}

const COOLDOWN_MS = 30_000;
const EWMA_ALPHA = 0.35;

type Listener = (nodes: BackendNodeState[]) => void;

class ApiLoadBalancer {
  private nodes: BackendNodeState[] = [];
  private cursor = 0;
  private listeners = new Set<Listener>();

  constructor() {
    this.syncFromConfig();
  }

  private syncFromConfig(): void {
    const urls = resolveConfiguredBackends();
    const defaultSet = new Set(DEFAULT_API_BACKENDS);
    const existing = new Map(this.nodes.map((n) => [n.url, n]));

    this.nodes = urls.map((url, idx) => {
      const prev = existing.get(url);
      if (prev) return prev;
      return {
        url,
        backendId: idx === 0 ? "gtu-api-primary" : `gtu-api-node-${idx + 1}`,
        isDefault: defaultSet.has(url),
        healthy: true,
        ewmaMs: null,
        requests: 0,
        failures: 0,
        cooldownUntil: 0,
        lastCheckedAt: null,
      };
    });
    this.emit();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.getNodes());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    const snapshot = this.getNodes();
    for (const fn of this.listeners) fn(snapshot);
  }

  getNodes(): BackendNodeState[] {
    const now = Date.now();
    return this.nodes.map((n) => ({
      ...n,
      healthy: n.cooldownUntil <= now,
    }));
  }

  addBackend(rawUrl: string): { ok: boolean; error?: string } {
    const url = normalizeBackendUrl(rawUrl);
    if (!url) {
      return { ok: false, error: "Enter a valid https:// or http:// API URL." };
    }
    if (this.nodes.some((n) => n.url === url)) {
      return { ok: false, error: "This backend URL is already in the pool." };
    }
    this.nodes.push({
      url,
      backendId: `gtu-api-node-${this.nodes.length + 1}`,
      isDefault: false,
      healthy: true,
      ewmaMs: null,
      requests: 0,
      failures: 0,
      cooldownUntil: 0,
      lastCheckedAt: null,
    });
    this.persistCustomBackends();
    this.emit();
    return { ok: true };
  }

  removeBackend(url: string): void {
    if (this.nodes.length <= 1) return;
    this.nodes = this.nodes.filter((n) => n.url !== url);
    this.persistCustomBackends();
    this.emit();
  }

  private persistCustomBackends(): void {
    if (typeof localStorage === "undefined") return;
    const custom = this.nodes.filter((n) => !n.isDefault).map((n) => n.url);
    try {
      localStorage.setItem(CUSTOM_BACKENDS_STORAGE_KEY, JSON.stringify(custom));
    } catch {
      // Ignore storage quota errors
    }
  }

  private orderedCandidates(): BackendNodeState[] {
    const now = Date.now();
    const healthy = this.nodes.filter((n) => n.cooldownUntil <= now);
    const pool = healthy.length > 0 ? healthy : [...this.nodes];

    // Rotate starting index for round-robin fairness, then bias toward lower EWMA latency
    const start = this.cursor % pool.length;
    this.cursor = (this.cursor + 1) % Math.max(1, pool.length);
    const rotated = [...pool.slice(start), ...pool.slice(0, start)];

    return rotated.sort((a, b) => {
      if (a.ewmaMs === null || b.ewmaMs === null) return 0;
      // Only override round-robin if latency gap is > 80ms
      const diff = a.ewmaMs - b.ewmaMs;
      return Math.abs(diff) > 80 ? diff : 0;
    });
  }

  private recordSuccess(node: BackendNodeState, elapsedMs: number, res: Response): void {
    node.requests += 1;
    node.cooldownUntil = 0;
    node.healthy = true;
    node.lastCheckedAt = Date.now();
    node.ewmaMs =
      node.ewmaMs === null
        ? Math.round(elapsedMs)
        : Math.round(EWMA_ALPHA * elapsedMs + (1 - EWMA_ALPHA) * node.ewmaMs);
    const id = res.headers.get("x-backend-id");
    if (id) node.backendId = id;
    this.emit();
  }

  private recordFailure(node: BackendNodeState): void {
    node.failures += 1;
    node.cooldownUntil = Date.now() + COOLDOWN_MS;
    node.healthy = false;
    node.lastCheckedAt = Date.now();
    this.emit();
  }

  /**
   * Builds a full URL against the current healthiest backend node
   * (used for direct browser PDF viewing/downloading links).
   */
  buildUrl(path: string): string {
    const candidates = this.orderedCandidates();
    const chosen = candidates[0] ?? this.nodes[0];
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${chosen?.url ?? DEFAULT_API_BACKENDS[0]}${cleanPath}`;
  }

  /**
   * Executes a fetch across the backend pool with automatic failover on 5xx / network errors.
   */
  async fetch(path: string, init?: RequestInit): Promise<Response> {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const candidates = this.orderedCandidates();
    let lastError: unknown = null;
    let lastResponse: Response | null = null;

    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i]!;
      const t0 = performance.now();
      try {
        const res = await globalThis.fetch(`${node.url}${cleanPath}`, init);
        const elapsed = performance.now() - t0;

        if (res.status >= 500 && i < candidates.length - 1) {
          this.recordFailure(node);
          lastResponse = res;
          continue;
        }

        if (res.status >= 500) {
          this.recordFailure(node);
        } else {
          this.recordSuccess(node, elapsed, res);
        }
        return res;
      } catch (err) {
        if (init?.signal?.aborted) throw err;
        this.recordFailure(node);
        lastError = err;
      }
    }

    if (lastResponse) return lastResponse;
    throw lastError ?? new Error("All backend API nodes failed to respond.");
  }

  async checkAllBackends(): Promise<BackendNodeState[]> {
    await Promise.all(
      this.nodes.map(async (node) => {
        const t0 = performance.now();
        try {
          const res = await globalThis.fetch(`${node.url}/api/health`, {
            signal: AbortSignal.timeout(5_000),
          });
          const elapsed = performance.now() - t0;
          if (res.ok) {
            this.recordSuccess(node, elapsed, res);
          } else {
            this.recordFailure(node);
          }
        } catch {
          this.recordFailure(node);
        }
      }),
    );
    return this.getNodes();
  }
}

export const apiBalancer = new ApiLoadBalancer();
