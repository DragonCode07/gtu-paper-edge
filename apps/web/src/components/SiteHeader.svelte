<script lang="ts">
  import Icon from "./Icon.svelte";
  import { onMount } from "svelte";
  import { apiBalancer, type BackendNodeState } from "../lib/api-balancer";
  import { router } from "../lib/router.svelte";

  let { onOpenPool }: { onOpenPool: () => void } = $props();

  let mobileOpen = $state(false);
  let dark = $state(false);
  let nodes = $state<BackendNodeState[]>(apiBalancer.getNodes());

  const healthyCount = $derived(nodes.filter((n) => n.healthy).length);

  onMount(() => {
    dark = document.documentElement.classList.contains("dark");
    const unsub = apiBalancer.subscribe((list) => {
      nodes = list;
    });
    return unsub;
  });

  function toggleTheme() {
    dark = !dark;
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("gtu-theme", dark ? "dark" : "light");
    } catch {}
  }

  function go(path: string, e: MouseEvent) {
    e.preventDefault();
    mobileOpen = false;
    router.navigate(path);
  }

  const navItems = [
    { href: "/", label: "Papers & Syllabus", page: "home" as const, icon: "file-text" },
    { href: "/timetable", label: "Exam Timetable", page: "timetable" as const, icon: "calendar" },
    { href: "/how-to-use", label: "How to Use", page: "how-to-use" as const, icon: "book" },
  ];
</script>

<header
  class="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-[var(--bg-canvas)]/90 backdrop-blur-md no-print"
>
  <div class="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
    <!-- Brand -->
    <a
      href="/"
      onclick={(e) => go("/", e)}
      class="flex items-center gap-2.5 group focus:outline-none"
    >
      <div
        class="w-9 h-9 rounded-xl bg-gradient-to-b from-blue-600 to-blue-700 text-white flex items-center justify-center shadow-sm ring-1 ring-blue-700/80"
      >
        <Icon name="file-text" class="w-4.5 h-4.5" />
      </div>
      <div class="leading-tight">
        <span class="font-display font-bold text-base tracking-tight block">
          GTU Papers
        </span>
        <span class="text-[11px] text-[var(--text-muted)] block">
          Papers &amp; Timetable
        </span>
      </div>
    </a>

    <!-- Menu-page-like bordered pill navigation buttons (Desktop) -->
    <nav aria-label="Primary" class="hidden md:flex items-center gap-2">
      {#each navItems as item}
                {@const active = router.current.page === item.page}
        <a
          href={item.href}
          onclick={(e) => go(item.href, e)}
          aria-current={active ? "page" : undefined}
          class="nav-menu-btn {active ? 'is-active' : ''}"
        >
          <Icon name={item.icon} class="w-4 h-4 shrink-0" />
          <span>{item.label}</span>
        </a>
      {/each}
    </nav>

    <!-- Right Controls: API Pool + Theme + Mobile Toggle -->
    <div class="flex items-center gap-2">
      <button
        type="button"
        onclick={onOpenPool}
        title="Manage load-balanced backend API nodes"
        class="nav-menu-btn !px-3 text-xs font-mono-code"
      >
        <Icon name="server" class="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
        <span class="hidden sm:inline">API Pool</span>
        <span
          class="px-1.5 py-0.5 rounded-md text-[11px] font-semibold {healthyCount > 0
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}"
        >
          {healthyCount}/{nodes.length}
        </span>
      </button>

      <button
        type="button"
        onclick={toggleTheme}
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        class="nav-menu-btn !p-2.5"
      >
        {#if dark}
          <Icon name="sun" class="w-4 h-4" />
        {:else}
          <Icon name="moon" class="w-4 h-4" />
        {/if}
      </button>

      <button
        type="button"
        onclick={() => (mobileOpen = !mobileOpen)}
        aria-label="Toggle navigation menu"
        aria-expanded={mobileOpen}
        class="nav-menu-btn !p-2.5 md:hidden"
      >
        {#if mobileOpen}
          <Icon name="x" class="w-4 h-4" />
        {:else}
          <Icon name="menu" class="w-4 h-4" />
        {/if}
      </button>
    </div>
  </div>

  <!-- Mobile Menu Drawer -->
  {#if mobileOpen}
    <div class="md:hidden border-t border-slate-200/80 dark:border-slate-800/80 px-4 py-3 bg-[var(--bg-surface)]">
      <nav aria-label="Mobile" class="grid grid-cols-1 gap-2">
        {#each navItems as item}
                    {@const active = router.current.page === item.page}
          <a
            href={item.href}
            onclick={(e) => go(item.href, e)}
            class="nav-menu-btn justify-start {active ? 'is-active' : ''}"
          >
            <Icon name={item.icon} class="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
          </a>
        {/each}
      </nav>
    </div>
  {/if}
</header>
