<script lang="ts">
  import { router } from "../lib/router.svelte";

  let { onOpenPool }: { onOpenPool: () => void } = $props();

  function go(path: string, e: MouseEvent) {
    e.preventDefault();
    router.navigate(path);
  }
</script>

<footer class="border-t border-slate-200/80 dark:border-slate-800/80 mt-14 no-print">
  <div class="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
    <p>
      Independent tool for Gujarat Technological University students. Files stream directly from official GTU sources.
    </p>
    <div class="flex items-center gap-4">
      <a href="/" onclick={(e) => go("/", e)} class="hover:text-[var(--text-primary)]">Papers</a>
      <a href="/timetable" onclick={(e) => go("/timetable", e)} class="hover:text-[var(--text-primary)]">Timetable</a>
      <a href="/how-to-use" onclick={(e) => go("/how-to-use", e)} class="hover:text-[var(--text-primary)]">How to Use</a>
      <button type="button" onclick={onOpenPool} class="hover:text-[var(--text-primary)] cursor-pointer">
        API Pool
      </button>
    </div>
  </div>
</footer>
