# GTU Paper Edge

High-speed rebuild of **GTU Papers, Syllabus & Timetable** on Cloudflare Workers with decoupled frontend and backend Workers, internal multi-backend load balancing, and Bun workspaces.

## Stack

- **Package Manager & Test Runner:** Bun (`bun.lock`, `bun test`, `bun build`)
- **Backend API (`apps/api` → `gtu-paper-api`):** Hono + TypeScript on Cloudflare Workers
- **Frontend SPA (`apps/web` → `gtu-paper-web`):** Svelte 5 (Runes) + Vite + Tailwind CSS v4 on Cloudflare Workers Static Assets

## Multi-Backend Load Balancing (Developer-Configured)

The frontend routes all `/api/*` requests through `apps/web/src/lib/api-balancer.ts` (EWMA latency-aware round-robin + automatic 30s circuit-breaker failover on `5xx` or network errors).

To scale out across multiple backend Workers:

1. Deploy additional copies of `apps/api` with distinct `BACKEND_ID` values (for example `gtu-api-node-2`).
2. Add their URLs in `apps/web/src/config/backends.config.ts` (`DEFAULT_API_BACKENDS`) or at build time via comma-separated `VITE_API_BACKENDS`:
   ```bash
   VITE_API_BACKENDS="https://gtu-paper-api.xyzsubdomain.workers.dev,https://gtu-paper-api-2.xyzsubdomain.workers.dev" bun run build:web
   ```

## Development

```bash
bun install
bun test
bun run build
```

## Deploy Separately to Cloudflare Workers

```bash
# 1. Backend API Worker
cd apps/api && bunx wrangler deploy

# 2. Frontend Static Assets Worker
cd apps/web && bun run build && bunx wrangler deploy
```
