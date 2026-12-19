<script lang="ts">
  import { slide } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import Icon from "./Icon.svelte";
  import { onMount } from "svelte";
  import { router } from "../lib/router.svelte";

  let mobileOpen = $state(false);
  let dark = $state(false);

  onMount(() => {
    dark = document.documentElement.classList.contains("dark");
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
  ];
</script>

<header
  class="sticky top-0 z-40 border-b border-slate-200/85 dark:border-slate-800/90 bg-[var(--bg-surface)]/92 backdrop-blur-md no-print"
>
  <!-- Official GTU Navy & Gold Top Bar -->
  <div class="h-[3px] w-full bg-gradient-to-r from-[#0b2d5b] via-[#c88a1e] to-[#0b2d5b]"></div>

  <div class="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
    <!-- Brand -->
    <a
      href="/"
      onclick={(e) => go("/", e)}
      class="flex items-center gap-3 group focus:outline-none"
    >
      <div
        class="w-9 h-9 rounded-lg bg-gradient-to-b from-[#164482] to-[#0b2d5b] text-white flex items-center justify-center shadow-[0_0_0_1px_#071f40,inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-1.5px_0_rgba(0,0,0,0.35),0_2px_6px_rgba(11,45,91,0.28)] transition-transform duration-200 group-hover:-translate-y-0.5 group-active:scale-95"
      >
        <span class="font-display font-bold text-xs tracking-wider text-[#f7d27a]">GTU</span>
      </div>
      <div class="leading-tight">
        <span class="font-display font-bold text-base tracking-tight block text-[var(--text-primary)]">
          GTU Papers
        </span>
        <span class="text-[11px] text-[var(--text-muted)] block">
          Gujarat Technological University
        </span>
      </div>
    </a>

    <!-- Menu-page-style tactile inset-shadow navigation buttons (Desktop only) -->
    <nav aria-label="Primary" class="hidden md:flex items-center gap-2.5">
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

    <!-- Right Controls: Theme Toggle + Mobile Hamburger (Mobile only) -->
    <div class="flex items-center gap-2">
      <button
        type="button"
        onclick={toggleTheme}
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        class="nav-menu-btn !p-2.5"
      >
        {#if dark}
          <Icon name="sun" class="w-4 h-4 text-amber-400" />
        {:else}
          <Icon name="moon" class="w-4 h-4 text-[#0b2d5b]" />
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

  <!-- Mobile Menu Drawer (Mobile only, smooth slide animation) -->
  {#if mobileOpen}
    <div
      transition:slide={{ duration: 220, easing: cubicOut }}
      class="md:hidden border-t border-slate-200/80 dark:border-slate-800 px-4 py-3 bg-[var(--bg-surface)]"
    >
      <nav aria-label="Mobile" class="grid grid-cols-1 gap-2">
        {#each navItems as item}
          {@const active = router.current.page === item.page}
          <a
            href={item.href}
            onclick={(e) => go(item.href, e)}
            aria-current={active ? "page" : undefined}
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
