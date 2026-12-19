<script lang="ts">
  import Icon from "./Icon.svelte";
  import { onMount } from "svelte";
  import { apiBalancer, type BackendNodeState } from "../lib/api-balancer";

  let { onClose }: { onClose: () => void } = $props();

  let nodes = $state<BackendNodeState[]>(apiBalancer.getNodes());
  let newUrl = $state("");
  let errorMsg = $state<string | null>(null);
  let checking = $state(false);

  onMount(() => {
    const unsub = apiBalancer.subscribe((list) => {
      nodes = list;
    });
    runCheck();
    return unsub;
  });

  async function runCheck() {
    checking = true;
    await apiBalancer.checkAllBackends();
    checking = false;
  }

  function handleAdd(e: SubmitEvent) {
    e.preventDefault();
    errorMsg = null;
    const res = apiBalancer.addBackend(newUrl);
    if (!res.ok) {
      errorMsg = res.error ?? "Could not add backend URL.";
      return;
    }
    newUrl = "";
    runCheck();
  }
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
  role="dialog"
  aria-modal="true"
  aria-label="Backend API Load Balancer Pool"
>
  <div class="surface-card w-full max-w-xl p-6 space-y-5">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 class="font-display font-bold text-lg flex items-center gap-2">
          <Icon name="server" class="w-5 h-5 text-blue-600 dark:text-blue-400" />
          Backend API Pool
        </h2>
        <p class="text-sm text-[var(--text-secondary)] mt-1">
          Requests balance across healthy Cloudflare Workers using latency-aware round-robin with automatic failover.
        </p>
      </div>
      <button
        type="button"
        onclick={onClose}
        aria-label="Close backend pool"
        class="btn-secondary p-2"
      >
        <Icon name="x" class="w-4 h-4" />
      </button>
    </div>

    <!-- Active Nodes List -->
    <div class="space-y-2.5 max-h-64 overflow-y-auto pr-1">
      {#each nodes as node (node.url)}
        <div
          class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-subtle)] ring-1 ring-slate-200/70 dark:ring-slate-700/60"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span
                class="w-2 h-2 rounded-full shrink-0 {node.healthy
                  ? 'bg-emerald-500'
                  : 'bg-rose-500'}"
              ></span>
              <span class="font-mono-code text-xs font-semibold truncate">
                {node.backendId}
              </span>
              {#if node.isDefault}
                <span class="text-[11px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium">
                  Default
                </span>
              {/if}
            </div>
            <p class="font-mono-code text-xs text-[var(--text-secondary)] truncate mt-0.5">
              {node.url}
            </p>
            <div class="flex items-center gap-3 text-[11px] text-[var(--text-muted)] mt-1 font-mono-code">
              <span>{node.ewmaMs !== null ? `${node.ewmaMs} ms` : "Not checked"}</span>
              <span>{node.requests} ok</span>
              <span>{node.failures} err</span>
            </div>
          </div>

          {#if !node.isDefault && nodes.length > 1}
            <button
              type="button"
              onclick={() => apiBalancer.removeBackend(node.url)}
              aria-label={`Remove ${node.url}`}
              class="btn-secondary p-2 text-rose-600 dark:text-rose-400"
            >
              <Icon name="trash" class="w-4 h-4" />
            </button>
          {/if}
        </div>
      {/each}
    </div>

    <!-- Add Extra Backend URL -->
    <form onsubmit={handleAdd} class="space-y-2">
      <label for="new-backend-url" class="block text-xs font-semibold text-[var(--text-secondary)]">
        Add another API Worker URL
      </label>
      <div class="flex gap-2">
        <input
          id="new-backend-url"
          type="url"
          bind:value={newUrl}
          placeholder="https://gtu-paper-api-2.your-subdomain.workers.dev"
          class="flex-1 px-3 py-2 rounded-lg text-sm font-mono-code bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <button type="submit" class="btn-primary px-4 py-2 text-sm shrink-0">
          <Icon name="plus" class="w-4 h-4" />
          Add backend
        </button>
      </div>
      {#if errorMsg}
        <p class="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
      {/if}
    </form>

    <div class="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-slate-800">
      <span class="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
        <Icon name="activity" class="w-3.5 h-3.5" />
        30s circuit-breaker cooldown per node
      </span>
      <button
        type="button"
        onclick={runCheck}
        disabled={checking}
        class="btn-secondary px-3.5 py-2 text-xs"
      >
        <Icon name="refresh" class="w-3.5 h-3.5 {checking ? 'animate-spin' : ''}" />
        {checking ? "Checking..." : "Check nodes"}
      </button>
    </div>
  </div>
</div>
