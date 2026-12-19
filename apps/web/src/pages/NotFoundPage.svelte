<script lang="ts">
  import { router } from "../lib/router.svelte";
</script>

<section class="surface-card p-10 text-center max-w-lg mx-auto space-y-4">
  <p class="font-mono-code text-xs font-semibold text-blue-600">404</p>
  <h1 class="font-display font-bold text-2xl">Page not found</h1>
  <p class="text-sm text-[var(--text-secondary)]">
    This URL does not match a GTU paper or timetable view.
  </p>
  <div class="flex justify-center gap-2 pt-2">
    <button
      type="button"
      onclick={() => router.navigate("/")}
      class="btn-primary px-4 py-2 text-sm"
    >
      Go to Papers
    </button>
    <button
      type="button"
      onclick={() => router.navigate("/timetable")}
      class="btn-secondary px-4 py-2 text-sm"
    >
      Open Timetable
    </button>
  </div>
</section>
