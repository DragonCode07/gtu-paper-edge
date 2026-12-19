<script lang="ts">
  import Icon from "../components/Icon.svelte";
  import { onMount } from "svelte";
  import {
    fetchTimetableExams,
    fetchTimetableSearch,
    fetchTimetableSemesters,
  } from "../lib/timetable-client";
  import {
    buildExportRows,
    buildTimetableFilename,
    exportTimetableDocx,
    exportTimetablePdf,
    type TimetableExportDoc,
  } from "../lib/timetable-export";
  import {
    ALL_BRANCHES,
    daysUntilExam,
    deriveBranches,
    deriveSubjects,
    filterRecords,
    findConflicts,
    formatCountdown,
    previewClashGroups,
  } from "../lib/timetable-filter";
  import type { SelectOption, SubjectRecord } from "../types/timetable.types";

  let exams = $state<SelectOption[]>([]);
  let sessions = $state<SelectOption[]>([]);
  let semesters = $state<SelectOption[]>([]);
  let records = $state<SubjectRecord[]>([]);

  let selectedSeason = $state("");
  let selectedExam = $state("");
  let selectedSemester = $state("");

  let loadingExams = $state(true);
  let loadingSemesters = $state(false);
  let loadingRecords = $state(false);
  let exporting = $state<"pdf" | "docx" | null>(null);
  let errorMsg = $state<string | null>(null);

  let selectedBranch = $state(ALL_BRANCHES);
  let subjectQuery = $state("");
  let selectedCodes = $state<string[]>([]);

  let collegeName = $state("Gujarat Technological University");
  let programTitle = $state("Bachelor of Engineering");
  let branchTitle = $state("Computer Engineering");
  let semesterTitle = $state("");
  let sessionTitle = $state("");
  let signatory = $state("Head of Department");

  const branches = $derived(deriveBranches(records));
  const subjects = $derived(deriveSubjects(records));
  const filteredRecords = $derived(
    filterRecords(records, {
      query: subjectQuery,
      branch: selectedBranch,
      selectedCodes,
    }),
  );
  const conflicts = $derived(findConflicts(filteredRecords));
  const clashMap = $derived(
    previewClashGroups(
      filteredRecords,
      selectedCodes.length > 0 || subjectQuery.trim().length > 0 || selectedBranch !== ALL_BRANCHES,
    ),
  );

  onMount(() => {
    loadExams();
  });

  async function loadExams() {
    loadingExams = true;
    errorMsg = null;
    try {
      const res = await fetchTimetableExams();
      exams = res.exams;
      sessions = res.sessions;
      selectedSeason = res.defaultSeason || res.sessions[0]?.value || "";
      sessionTitle =
        res.sessions.find((s) => s.value === selectedSeason)?.label ?? selectedSeason;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "Could not load GTU exams. Retry.";
    } finally {
      loadingExams = false;
    }
  }

  async function handleExamChange() {
    semesters = [];
    selectedSemester = "";
    records = [];
    selectedCodes = [];
    selectedBranch = ALL_BRANCHES;
    if (!selectedExam) return;

    const examObj = exams.find((e) => e.value === selectedExam);
    if (examObj) programTitle = examObj.label;

    loadingSemesters = true;
    errorMsg = null;
    try {
      const res = await fetchTimetableSemesters(selectedExam, selectedSeason);
      semesters = res.semesters;
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : "Could not load semesters for this exam. Retry.";
    } finally {
      loadingSemesters = false;
    }
  }

  async function handleLoadTimetable() {
    if (!selectedExam || !selectedSemester) return;
    loadingRecords = true;
    errorMsg = null;
    records = [];
    selectedCodes = [];
    selectedBranch = ALL_BRANCHES;

    const semObj = semesters.find((s) => s.value === selectedSemester);
    semesterTitle = semObj ? `Semester ${semObj.label}` : selectedSemester;

    try {
      const res = await fetchTimetableSearch(selectedExam, selectedSemester, selectedSeason);
      records = res.records;
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : "Could not load timetable from GTU. Retry.";
    } finally {
      loadingRecords = false;
    }
  }

  function toggleSubjectCode(code: string) {
    if (selectedCodes.includes(code)) {
      selectedCodes = selectedCodes.filter((c) => c !== code);
    } else {
      selectedCodes = [...selectedCodes, code];
    }
  }

  function buildExportDoc(): TimetableExportDoc {
    return {
      college: collegeName.trim() || "Gujarat Technological University",
      subtitle: "GTU Examination Timetable",
      program: programTitle.trim() || selectedExam,
      branch:
        branchTitle.trim() ||
        (selectedBranch !== ALL_BRANCHES ? `Branch ${selectedBranch}` : "All Branches"),
      semester: semesterTitle.trim() || selectedSemester,
      session: sessionTitle.trim() || selectedSeason,
      hod: signatory.trim() || "Head of Department",
      rows: buildExportRows(filteredRecords),
    };
  }

  async function handleExportPdf() {
    if (filteredRecords.length === 0) return;
    exporting = "pdf";
    errorMsg = null;
    try {
      const doc = buildExportDoc();
      const filename = buildTimetableFilename(programTitle, semesterTitle, "pdf");
      await exportTimetablePdf(doc, filename);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "PDF export failed. Retry.";
    } finally {
      exporting = null;
    }
  }

  async function handleExportDocx() {
    if (filteredRecords.length === 0) return;
    exporting = "docx";
    errorMsg = null;
    try {
      const doc = buildExportDoc();
      const filename = buildTimetableFilename(programTitle, semesterTitle, "docx");
      await exportTimetableDocx(doc, filename);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "DOCX export failed. Retry.";
    } finally {
      exporting = null;
    }
  }
</script>

<div class="space-y-8">
  <section class="space-y-2.5 max-w-2xl no-print">
    <h1 class="font-display font-bold text-3xl sm:text-4xl tracking-tight">
      GTU Exam Timetable Builder
    </h1>
    <p class="text-[var(--text-secondary)] text-base leading-relaxed">
      Fetch live dates from the GTU timetable portal, filter your subjects, spot exam clashes, and export a clean PDF or DOCX sheet.
    </p>
  </section>

  {#if errorMsg}
    <div class="surface-card p-4 border-l-4 border-rose-500 flex items-center justify-between gap-3 no-print">
      <span class="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</span>
      <button type="button" onclick={loadExams} class="btn-secondary px-3 py-1.5 text-xs">
        <Icon name="refresh" class="w-3.5 h-3.5" />
        Reload exams
      </button>
    </div>
  {/if}

  <section class="surface-card p-5 sm:p-6 space-y-5 no-print">
    {#if sessions.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold text-[var(--text-secondary)] mr-1">Session:</span>
        {#each sessions as s}
          <button
            type="button"
            onclick={() => {
              selectedSeason = s.value;
              sessionTitle = s.label;
              if (selectedExam) handleExamChange();
            }}
            class="nav-menu-btn !py-1.5 !px-3 text-xs {selectedSeason === s.value ? 'is-active' : ''}"
          >
            {s.label}
          </button>
        {/each}
      </div>
    {/if}

    <div class="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
      <div class="md:col-span-5 space-y-1.5">
        <label for="tt-exam" class="block text-xs font-semibold text-[var(--text-secondary)]">
          1. Exam
        </label>
        <select
          id="tt-exam"
          bind:value={selectedExam}
          onchange={handleExamChange}
          disabled={loadingExams}
          class="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">{loadingExams ? "Loading exams..." : "Select exam"}</option>
          {#each exams as exam}
            <option value={exam.value}>{exam.label}</option>
          {/each}
        </select>
      </div>

      <div class="md:col-span-4 space-y-1.5">
        <label for="tt-sem" class="block text-xs font-semibold text-[var(--text-secondary)]">
          2. Semester
        </label>
        <select
          id="tt-sem"
          bind:value={selectedSemester}
          disabled={!selectedExam || loadingSemesters}
          class="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">
            {loadingSemesters ? "Loading semesters..." : "Select semester"}
          </option>
          {#each semesters as sem}
            <option value={sem.value}>{sem.label}</option>
          {/each}
        </select>
      </div>

      <div class="md:col-span-3">
        <button
          type="button"
          onclick={handleLoadTimetable}
          disabled={!selectedExam || !selectedSemester || loadingRecords}
          class="btn-primary w-full py-2.5 px-4 text-sm"
        >
          {#if loadingRecords}
            <Icon name="loader" class="w-4 h-4 animate-spin" />
            Fetching dates...
          {:else}
            <Icon name="search" class="w-4 h-4" />
            Load timetable
          {/if}
        </button>
      </div>
    </div>
  </section>

  {#if records.length > 0}
    <section class="surface-card p-5 sm:p-6 space-y-5 no-print">
      <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div class="md:col-span-4 space-y-1.5">
          <label for="tt-branch" class="block text-xs font-semibold text-[var(--text-secondary)]">
            3. Filter by branch
          </label>
          <select
            id="tt-branch"
            bind:value={selectedBranch}
            class="w-full px-3.5 py-2 rounded-xl text-sm font-mono-code bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
          >
            <option value={ALL_BRANCHES}>All branches ({branches.length})</option>
            {#each branches as b}
              <option value={b}>Branch {b}</option>
            {/each}
          </select>
        </div>

        <div class="md:col-span-8 space-y-1.5">
          <label for="tt-search" class="block text-xs font-semibold text-[var(--text-secondary)]">
            Filter by subject code or name
          </label>
          <input
            id="tt-search"
            type="text"
            bind:value={subjectQuery}
            placeholder="Type code or subject name (for example, 3150713 or Python)"
            class="w-full px-3.5 py-2 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between text-xs">
          <span class="font-semibold text-[var(--text-secondary)]">
            Pick specific subjects ({selectedCodes.length} picked)
          </span>
          {#if selectedCodes.length > 0}
            <button
              type="button"
              onclick={() => (selectedCodes = [])}
              class="text-blue-600 hover:underline cursor-pointer"
            >
              Clear selection
            </button>
          {/if}
        </div>
        <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 rounded-xl bg-[var(--bg-subtle)]">
          {#each subjects.slice(0, 80) as sub (sub.code)}
            <button
              type="button"
              onclick={() => toggleSubjectCode(sub.code)}
              class="text-xs px-2.5 py-1 rounded-lg font-mono-code transition-colors cursor-pointer {selectedCodes.includes(sub.code)
                ? 'bg-blue-600 text-white'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-slate-200/80 dark:ring-slate-700 hover:text-[var(--text-primary)]'}"
            >
              {sub.code}
            </button>
          {/each}
        </div>
      </div>

      <div class="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            bind:value={collegeName}
            placeholder="College / Institute name"
            class="px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
          />
          <input
            type="text"
            bind:value={branchTitle}
            placeholder="Branch name"
            class="px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
          />
          <input
            type="text"
            bind:value={signatory}
            placeholder="Signatory title"
            class="px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
          />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <span class="text-xs text-[var(--text-muted)] font-mono-code">
            Showing {filteredRecords.length} of {records.length} exam entries
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onclick={handleExportPdf}
              disabled={filteredRecords.length === 0 || exporting !== null}
              class="btn-primary px-4 py-2 text-xs"
            >
              {#if exporting === "pdf"}
                <Icon name="loader" class="w-3.5 h-3.5 animate-spin" />
                Exporting PDF...
              {:else}
                <Icon name="download" class="w-3.5 h-3.5" />
                Export PDF
              {/if}
            </button>

            <button
              type="button"
              onclick={handleExportDocx}
              disabled={filteredRecords.length === 0 || exporting !== null}
              class="btn-secondary px-4 py-2 text-xs"
            >
              {#if exporting === "docx"}
                <Icon name="loader" class="w-3.5 h-3.5 animate-spin" />
                Exporting DOCX...
              {:else}
                <Icon name="file-text" class="w-3.5 h-3.5" />
                Export DOCX
              {/if}
            </button>

            <button
              type="button"
              onclick={() => window.print()}
              disabled={filteredRecords.length === 0}
              class="btn-secondary px-4 py-2 text-xs"
            >
              <Icon name="printer" class="w-3.5 h-3.5" />
              Print timetable
            </button>
          </div>
        </div>
      </div>
    </section>

    {#if conflicts.length > 0}
      <div class="surface-card p-4 border-l-4 border-rose-500 space-y-1 no-print">
        <p class="text-sm font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2">
          <Icon name="alert" class="w-4 h-4" />
          {conflicts.length} exam time clash{conflicts.length === 1 ? "" : "es"} detected
        </p>
        {#each conflicts as c}
          <p class="text-xs text-[var(--text-secondary)]">
            {c.date} ({c.day}, {c.time}): <span class="font-mono-code font-semibold">{c.codes.join(" vs ")}</span>
          </p>
        {/each}
      </div>
    {/if}

    <section class="surface-card print-sheet p-6 sm:p-8 overflow-x-auto">
      <div class="text-center space-y-1 pb-5 border-b border-slate-200 dark:border-slate-800">
        <h2 class="font-display font-bold text-xl">{collegeName}</h2>
        <p class="text-sm font-medium text-[var(--text-secondary)]">
          {programTitle} · {branchTitle} · {semesterTitle} ({sessionTitle})
        </p>
      </div>

      <table class="w-full mt-5 text-left border-collapse text-sm">
        <thead>
          <tr class="border-b border-slate-300 dark:border-slate-700 text-xs uppercase tracking-wider text-[var(--text-muted)]">
            <th class="py-2.5 pr-3">Code</th>
            <th class="py-2.5 pr-3">Subject</th>
            <th class="py-2.5 pr-3">Date &amp; Day</th>
            <th class="py-2.5 pr-3">Time</th>
            <th class="py-2.5 text-right no-print">Countdown</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200/70 dark:divide-slate-800">
          {#each filteredRecords as row (row.subjectCode)}
            <tr class={clashMap.get(row.subjectCode) ? "bg-rose-500/10" : ""}>
              <td class="py-2.5 pr-3 font-mono-code font-semibold whitespace-nowrap">
                {row.subjectCode}
              </td>
              <td class="py-2.5 pr-3">{row.subjectName}</td>
              <td class="py-2.5 pr-3 whitespace-nowrap font-mono-code text-xs">
                {row.formattedDate} ({row.dayOfWeek})
              </td>
              <td class="py-2.5 pr-3 whitespace-nowrap font-mono-code text-xs">
                {row.examTime}
              </td>
              <td class="py-2.5 text-right whitespace-nowrap text-xs text-[var(--text-muted)] no-print">
                {formatCountdown(daysUntilExam(row))}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {:else if !loadingRecords && !loadingExams}
    <div class="surface-card p-10 text-center space-y-2 no-print">
      <Icon name="calendar" class="w-8 h-8 mx-auto text-blue-600/70" />
      <p class="font-medium text-sm">Select an exam and semester above to load dates.</p>
      <p class="text-xs text-[var(--text-muted)]">
        Data loads live from the official GTU timetable portal and caches at the edge.
      </p>
    </div>
  {/if}
</div>
