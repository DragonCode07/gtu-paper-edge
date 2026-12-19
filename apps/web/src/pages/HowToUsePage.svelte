<script lang="ts">
  import Icon from "../components/Icon.svelte";
  import { router } from "../lib/router.svelte";
</script>

<div class="space-y-8 max-w-3xl">
  <section class="space-y-2.5">
    <h1 class="font-display font-bold text-3xl sm:text-4xl tracking-tight">
      How to Use GTU Papers
    </h1>
    <p class="text-[var(--text-secondary)] text-base leading-relaxed">
      Find question papers, build an exam timetable, or connect multiple Cloudflare Workers backend APIs for load balancing.
    </p>
  </section>

  <div class="grid grid-cols-1 gap-5">
    <article class="surface-card p-6 space-y-2.5">
      <h2 class="font-display font-bold text-lg flex items-center gap-2">
        <Icon name="file-text" class="w-5 h-5 text-blue-600" />
        1. Download &amp; Merge Question Papers
      </h2>
      <ol class="list-decimal list-inside space-y-1.5 text-sm text-[var(--text-secondary)]">
        <li>Select your GTU course code (for example, <span class="font-mono-code font-semibold">BE</span> or <span class="font-mono-code font-semibold">DI</span>).</li>
        <li>Enter up to 5 subject codes separated by commas and click <strong>Find papers</strong>.</li>
        <li>Open any PDF directly, download individual papers, or check multiple files to merge them into one PDF or a ZIP archive in your browser.</li>
      </ol>
      <div class="pt-2">
        <button
          type="button"
          onclick={() => router.navigate("/")}
          class="btn-secondary px-3.5 py-2 text-xs"
        >
          Open paper finder
        </button>
      </div>
    </article>

    <article class="surface-card p-6 space-y-2.5">
      <h2 class="font-display font-bold text-lg flex items-center gap-2">
        <Icon name="calendar" class="w-5 h-5 text-blue-600" />
        2. Build a Personal Exam Timetable
      </h2>
      <ol class="list-decimal list-inside space-y-1.5 text-sm text-[var(--text-secondary)]">
        <li>Choose the exam session, exam name, and semester, then click <strong>Load timetable</strong>.</li>
        <li>Filter by branch code, search by name, or click subject code chips to keep only your papers.</li>
        <li>Review automatic clash highlights and export as a printable PDF or editable DOCX file.</li>
      </ol>
      <div class="pt-2">
        <button
          type="button"
          onclick={() => router.navigate("/timetable")}
          class="btn-secondary px-3.5 py-2 text-xs"
        >
          Open timetable builder
        </button>
      </div>
    </article>

    <article class="surface-card p-6 space-y-2.5">
      <h2 class="font-display font-bold text-lg flex items-center gap-2">
        <Icon name="server" class="w-5 h-5 text-blue-600" />
        3. Scale Across Multiple Backend APIs
      </h2>
      <p class="text-sm text-[var(--text-secondary)] leading-relaxed">
        The frontend and API run as separate Cloudflare Workers. You can register additional backend Worker URLs via the <strong>API Pool</strong> button in the header or via the comma-separated <span class="font-mono-code">VITE_API_BACKENDS</span> build variable. Traffic balances across healthy nodes with latency-aware round-robin and automatic 30-second circuit-breaker failover.
      </p>
    </article>
  </div>
</div>
