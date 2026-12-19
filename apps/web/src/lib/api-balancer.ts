// Internal client-side multi-backend load balancer with EWMA latency routing,
// round-robin tie-breaking, 30s circuit-breaker cooldown, and automatic failover.
// Configured exclusively via src/config/backends.config.ts and VITE_API_BACKENDS.

import {
  DEFAULT_API_BACKENDS,
  resolveConfiguredBackends,
} from "../config/backends.config";

export interface BackendNodeState {
  url: string;
  backendId: string;
  healthy: boolean;
  ewmaMs: number | null;
  requests: number;
  failures: number;
  cooldownUntil: number;
}

const COOLDOWN_MS = 30_000;
const EWMA_ALPHA = 0.35;

class ApiLoadBalancer {
  private nodes: BackendNodeState[] = [];
  private cursor = 0;

  constructor() {
    const urls = resolveConfiguredBackends();
    this.nodes = urls.map((url, idx) => ({
      url,
      backendId: idx === 0 ? "gtu-api-primary" : `gtu-api-node-${idx + 1}`,
      healthy: true,
      ewmaMs: null,
      requests: 0,
      failures: 0,
      cooldownUntil: 0,
    }));
  }

  private orderedCandidates(): BackendNodeState[] {
    const now = Date.now();
    const healthy = this.nodes.filter((n) => n.cooldownUntil <= now);
    const pool = healthy.length > 0 ? healthy : [...this.nodes];

    const start = this.cursor % pool.length;
    this.cursor = (this.cursor + 1) % Math.max(1, pool.length);
    const rotated = [...pool.slice(start), ...pool.slice(0, start)];

    return rotated.sort((a, b) => {
      if (a.ewmaMs === null || b.ewmaMs === null) return 0;
      const diff = a.ewmaMs - b.ewmaMs;
      return Math.abs(diff) > 80 ? diff : 0;
    });
  }

  private recordSuccess(node: BackendNodeState, elapsedMs: number, res: Response): void {
    node.requests += 1;
    node.cooldownUntil = 0;
    node.healthy = true;
    node.ewmaMs =
      node.ewmaMs === null
        ? Math.round(elapsedMs)
        : Math.round(EWMA_ALPHA * elapsedMs + (1 - EWMA_ALPHA) * node.ewmaMs);
    const id = res.headers.get("x-backend-id");
    if (id) node.backendId = id;
  }

  private recordFailure(node: BackendNodeState): void {
    node.failures += 1;
    node.cooldownUntil = Date.now() + COOLDOWN_MS;
    node.healthy = false;
  }

  buildUrl(path: string): string {
    const candidates = this.orderedCandidates();
    const chosen = candidates[0] ?? this.nodes[0];
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${chosen?.url ?? DEFAULT_API_BACKENDS[0]}${cleanPath}`;
  }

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
    throw lastError ?? new Error("Backend API failed to respond.");
  }
}

export const apiBalancer = new ApiLoadBalancer();
