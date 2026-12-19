<script lang="ts">
  import { fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import Icon from "../components/Icon.svelte";
  import { onMount } from "svelte";
  import DownloadResults from "../components/DownloadResults.svelte";
  import { DOWNLOAD_CONFIG } from "../config/download.config";
  import { COURSES, SUBJECT_CODE_PATTERN } from "../constants/courses";
  import { discoverPapers } from "../lib/paper-engine";
  import {
    clearRecentSearches,
    loadRecentSearches,
    saveRecentSearch,
    type RecentSearch,
  } from "../lib/recent-searches";
  import type { DownloadFileItem } from "../types/download.types";

  let {
    initialCourse,
    initialSubjects,
  }: {
    initialCourse?: string;
    initialSubjects?: string[];
  } = $props();

  let course = $state("BE");
  let courseFilter = $state("");
  let subjectText = $state("");
  let recent = $state<RecentSearch[]>([]);

  let loading = $state(false);
  let pendingCount = $state(0);
  let files = $state<DownloadFileItem[]>([]);
  let failed = $state<string[]>([]);
  let processingTime = $state("");
  let validationError = $state<string | null>(null);
  let hasSearched = $state(false);

  let activeController: AbortController | null = null;

  const filteredCourses = $derived(
    courseFilter.trim()
      ? COURSES.filter((c) =>
          c.toLowerCase().includes(courseFilter.trim().toLowerCase()),
        )
      : [...COURSES],
  );

  onMount(() => {
    recent = loadRecentSearches();
    if (initialCourse && (COURSES as readonly string[]).includes(initialCourse)) {
      course = initialCourse;
    }
    if (initialSubjects && initialSubjects.length > 0) {
      subjectText = initialSubjects.join(", ");
      runSearch(course, initialSubjects);
    }
  });

  function parseSubjects(raw: string): { valid: string[]; error: string | null } {
    const tokens = [
      ...new Set(
        raw
          .split(/[\s,]+/)
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
    if (tokens.length === 0) {
      return { valid: [], error: "Enter at least one GTU subject code (for example, 3150713)." };
    }
    if (tokens.length > DOWNLOAD_CONFIG.maxSubjectsPerRequest) {
      return {
        valid: [],
        error: `Enter up to ${DOWNLOAD_CONFIG.maxSubjectsPerRequest} subject codes per search.`,
      };
    }
    const invalid = tokens.filter((t) => !SUBJECT_CODE_PATTERN.test(t));
    if (invalid.length > 0) {
      return {
        valid: [],
        error: `Invalid subject code: ${invalid.join(", ")}. Use 4–14 letters or numbers.`,
      };
    }
    return { valid: tokens, error: null };
  }

  async function runSearch(targetCourse: string, subjects: string[]) {
    activeController?.abort();
    activeController = new AbortController();

    validationError = null;
    loading = true;
    hasSearched = true;
    files = [];
    failed = [];
    processingTime = "";

    const url = new URL(window.location.href);
    url.pathname = "/";
    url.searchParams.set("course", targetCourse);
    url.searchParams.set("subjects", subjects.join(","));
    window.history.replaceState({}, "", url.toString());

    recent = saveRecentSearch(targetCourse, subjects);

    await discoverPapers(
      targetCourse,
      subjects,
      (ev) => {
        if (ev.type === "start") {
          pendingCount = ev.pendingCount;
        } else if (ev.type === "file") {
          files = [...files, ev.file];
        } else if (ev.type === "settled") {
          pendingCount = Math.max(0, pendingCount - 1);
          if (ev.failed) failed = [...failed, ev.failed];
        } else if (ev.type === "done") {
          processingTime = ev.processingTime;
          loading = false;
        }
      },
      activeController.signal,
    );
  }

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const { valid, error } = parseSubjects(subjectText);
    if (error) {
      validationError = error;
      return;
    }
    runSearch(course, valid);
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      const { valid, error } = parseSubjects(subjectText);
      if (error) {
        validationError = error;
        return;
      }
      runSearch(course, valid);
    }
  }

  function applyRecent(item: RecentSearch) {
    course = item.course;
    subjectText = item.subjects.join(", ");
    runSearch(item.course, item.subjects);
  }

  function handleClearRecent() {
    clearRecentSearches();
    recent = [];
  }
</script>

<div class="space-y-8">
  <!-- Hero -->
  <section class="space-y-2.5 max-w-2xl">
    <div class="inline-flex items-center gap-2 text-xs font-mono-code font-semibold uppercase tracking-wider text-[#0b2d5b] dark:text-[#e0a63b]">
      <span class="w-1.5 h-1.5 rounded-full bg-[#c88a1e]"></span>
      GTU Question Bank &amp; Syllabus Archive
    </div>
    <h1 class="font-display font-bold text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)]">
      GTU Question Papers &amp; Syllabus
    </h1>
    <p class="text-[var(--text-secondary)] text-base leading-relaxed">
      Find previous-year GTU question papers and syllabus PDFs by course and subject code. Merge papers or pack a ZIP directly in your browser.
    </p>
  </section>

  <!-- Search Form Card -->
  <form onsubmit={handleSubmit} class="surface-card p-5 sm:p-6 space-y-5">
    <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
      <!-- Course Selector -->
      <div class="md:col-span-4 space-y-1.5">
        <label for="course-select" class="block text-xs font-semibold text-[var(--text-secondary)]">
          Course ({COURSES.length} GTU programs)
        </label>
        <select
          id="course-select"
          bind:value={course}
          class="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono-code font-semibold bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b] transition-shadow"
        >
          {#each filteredCourses as c}
            <option value={c}>{c}</option>
          {/each}
        </select>
        <input
          type="text"
          bind:value={courseFilter}
          placeholder="Filter course code..."
          aria-label="Filter course list"
          class="w-full px-3 py-1.5 rounded-lg text-xs bg-transparent ring-1 ring-slate-200/90 dark:ring-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b] transition-shadow"
        />
      </div>

      <!-- Subject Codes -->
      <div class="md:col-span-8 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <label for="subject-codes" class="block text-xs font-semibold text-[var(--text-secondary)]">
            Subject codes
          </label>
          <span class="text-[11px] text-[var(--text-muted)]">
            Up to {DOWNLOAD_CONFIG.maxSubjectsPerRequest} codes, comma-separated
          </span>
        </div>

        <div class="relative">
          <input
            id="subject-codes"
            type="text"
            bind:value={subjectText}
            onkeydown={handleKeydown}
            placeholder="3150713, 3150703, 3150711"
            autocomplete="off"
            spellcheck="false"
            class="w-full px-4 py-2.5 pr-10 rounded-xl text-sm font-mono-code bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b] transition-shadow"
          />
          {#if subjectText}
            <button
              type="button"
              onclick={() => (subjectText = "")}
              aria-label="Clear subject codes"
              class="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Icon name="x" class="w-4 h-4" />
            </button>
          {/if}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5">
          <div class="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span>Examples:</span>
            {#each [["BE", "3150713"], ["BE", "3140705"], ["DI", "4330702"]] as [exCourse, exSub]}
              <button
                type="button"
                onclick={() => {
                  course = exCourse!;
                  subjectText = exSub!;
                  runSearch(exCourse!, [exSub!]);
                }}
                class="btn-secondary !px-2.5 !py-1 !rounded-md font-mono-code text-xs"
              >
                {exCourse}/{exSub}
              </button>
            {/each}
          </div>

          <button
            type="submit"
            disabled={loading}
            class="btn-primary px-5 py-2.5 text-sm"
          >
            {#if loading}
              <Icon name="loader" class="w-4 h-4 animate-spin" />
              Checking archive...
            {:else}
              <Icon name="search" class="w-4 h-4" />
              Find papers
            {/if}
          </button>
        </div>
      </div>
    </div>

    {#if validationError}
      <p class="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3 py-2 rounded-lg">
        {validationError}
      </p>
    {/if}

    <!-- Recent Searches -->
    {#if recent.length > 0}
      <div class="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-[var(--text-muted)] flex items-center gap-1">
            <Icon name="clock" class="w-3.5 h-3.5" />
            Recent:
          </span>
          {#each recent as item}
            <button
              type="button"
              onclick={() => applyRecent(item)}
              class="btn-secondary !px-2.5 !py-1 !rounded-lg font-mono-code text-xs"
            >
              {item.course}: {item.subjects.join(", ")}
            </button>
          {/each}
        </div>

        <button
          type="button"
          onclick={handleClearRecent}
          class="text-xs text-[var(--text-muted)] hover:text-rose-600 flex items-center gap-1 transition-colors cursor-pointer"
        >
          <Icon name="trash" class="w-3.5 h-3.5" />
          Clear history
        </button>
      </div>
    {/if}
  </form>

  <!-- Streaming Results -->
  {#if hasSearched}
    <div in:fly={{ y: 10, duration: 240, easing: cubicOut }}>
      <DownloadResults
        {files}
        {failed}
        {pendingCount}
        {processingTime}
        {course}
        onRetryFailed={(subs) => runSearch(course, subs)}
      />
    </div>
  {/if}
</div>
