<script lang="ts">
  import { fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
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
    type TimetableFontSize,
  } from "../lib/timetable-export";
  import {
    ALL_BRANCHES,
    deriveBranches,
    deriveSubjects,
    filterRecords,
  } from "../lib/timetable-filter";
  import type { SelectOption, SubjectRecord } from "../types/timetable.types";

  const KEY_COLLEGE = "gtu-timetable:college";
  const KEY_HOD = "gtu-timetable:hod";
  const KEY_BRANCH = "gtu-timetable:branch";
  const KEY_FONT_SIZE = "gtu-timetable:font-size";

  const COLLEGE_PRESETS = [
    "Gujarat Technological University",
    "Grow More Faculty of Engineering",
    "Grow More Faculty of Diploma Engineering",
    "L. D. College of Engineering, Ahmedabad",
  ];

  const BRANCH_PRESETS = [
    "Computer Engineering",
    "Information Technology",
    "Mechanical Engineering",
    "Civil Engineering",
    "Electrical Engineering",
    "Electronics & Communication Engineering",
    "Chemical Engineering",
    "Automobile Engineering",
  ];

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

  // Formal GTU Examination Timetable customization fields (shared by On-Page Preview, Print, PDF & DOCX)
  let collegeName = $state("Gujarat Technological University");
  let subtitle = $state("GTU EXAMINATION TIMETABLE");
  let programTitle = $state("BE-BACHELOR OF ENGINEERING");
  let branchTitle = $state("Computer Engineering");
  let semesterTitle = $state("Semester 5");
  let sessionTitle = $state("W2026");
  let signatory = $state("Head of Department");
  let fontSize = $state<TimetableFontSize>("standard");

  const branches = $derived(deriveBranches(records));
  const subjects = $derived(deriveSubjects(records));
  const filteredRecords = $derived(
    filterRecords(records, {
      query: subjectQuery,
      branch: selectedBranch,
      selectedCodes,
    }),
  );

  const previewScale = $derived.by(() => {
    switch (fontSize) {
      case "compact":
        return {
          title: "text-[20px] sm:text-[22px]",
          sub: "text-[14px] sm:text-[16px]",
          meta: "text-[12.5px]",
          table: "text-[12px]",
          hod: "text-[13px]",
        };
      case "large":
        return {
          title: "text-[24px] sm:text-[28px]",
          sub: "text-[17px] sm:text-[20px]",
          meta: "text-[15.5px]",
          table: "text-[15px]",
          hod: "text-[16px]",
        };
      default:
        return {
          title: "text-[22px] sm:text-[25px]",
          sub: "text-[15px] sm:text-[18px]",
          meta: "text-[14px]",
          table: "text-[13.5px]",
          hod: "text-[14.5px]",
        };
    }
  });

  onMount(() => {
    try {
      const savedCollege = localStorage.getItem(KEY_COLLEGE);
      const savedHod = localStorage.getItem(KEY_HOD);
      const savedBranch = localStorage.getItem(KEY_BRANCH);
      const savedSize = localStorage.getItem(KEY_FONT_SIZE) as TimetableFontSize | null;
      if (savedCollege) collegeName = savedCollege;
      if (savedHod) signatory = savedHod;
      if (savedBranch) branchTitle = savedBranch;
      if (savedSize === "compact" || savedSize === "standard" || savedSize === "large") {
        fontSize = savedSize;
      }
    } catch {}
    loadExams();
  });

  function persistPref(key: string, val: string) {
    try {
      localStorage.setItem(key, val);
    } catch {}
  }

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
      subtitle: subtitle.trim() || "GTU EXAMINATION TIMETABLE",
      program: programTitle.trim() || selectedExam,
      branch:
        branchTitle.trim() ||
        (selectedBranch !== ALL_BRANCHES ? `Branch ${selectedBranch}` : "All Branches"),
      semester: semesterTitle.trim() || selectedSemester,
      session: sessionTitle.trim() || selectedSeason,
      hod: signatory.trim() || "Head of Department",
      fontSize,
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
    <div class="inline-flex items-center gap-2 text-xs font-mono-code font-semibold uppercase tracking-wider text-[#0b2d5b] dark:text-[#e0a63b]">
      <span class="w-1.5 h-1.5 rounded-full bg-[#c88a1e]"></span>
      GTU Examination Schedule
    </div>
    <h1 class="font-display font-bold text-3xl sm:text-4xl tracking-tight">
      GTU Exam Timetable Builder
    </h1>
    <p class="text-[var(--text-secondary)] text-base leading-relaxed">
      Fetch live dates from the GTU timetable portal, filter your subjects, customize the header, and print or export an identical PDF or DOCX sheet.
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

  <!-- Step 1: Select Session, Exam & Semester -->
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
          class="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b]"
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
          class="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b]"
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
    <div in:fly={{ y: 10, duration: 240, easing: cubicOut }} class="space-y-6">
      <!-- Step 2: Filter & Customize Sheet -->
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
              class="w-full px-3.5 py-2 rounded-xl text-sm bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0b2d5b] dark:focus:ring-[#e0a63b]"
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
                class="text-[#0b2d5b] dark:text-[#e0a63b] hover:underline cursor-pointer font-medium"
              >
                Clear selection
              </button>
            {/if}
          </div>
          <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2.5 rounded-xl bg-[var(--bg-subtle)]">
            {#each subjects.slice(0, 80) as sub (sub.code)}
              <button
                type="button"
                onclick={() => toggleSubjectCode(sub.code)}
                class="text-xs px-2.5 py-1 rounded-lg font-mono-code transition-all duration-150 cursor-pointer {selectedCodes.includes(sub.code)
                  ? 'bg-[#0b2d5b] text-white shadow-xs'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-slate-200/80 dark:ring-slate-700 hover:text-[var(--text-primary)]'}"
              >
                {sub.code}
              </button>
            {/each}
          </div>
        </div>

        <!-- Document Header & Size Customization -->
        <div class="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-semibold text-[var(--text-secondary)]">
              Customize Timetable Sheet (applies to Preview, Print, PDF &amp; DOCX)
            </span>

            <div class="flex items-center gap-1.5">
              <span class="text-xs text-[var(--text-muted)] mr-1">Text size:</span>
              {#each [["compact", "Compact"], ["standard", "Standard"], ["large", "Large"]] as [val, label]}
                <button
                  type="button"
                  onclick={() => {
                    fontSize = val as TimetableFontSize;
                    persistPref(KEY_FONT_SIZE, val!);
                  }}
                  class="nav-menu-btn !py-1 !px-2.5 text-xs {fontSize === val ? 'is-active' : ''}"
                >
                  {label}
                </button>
              {/each}
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div class="space-y-1">
              <label for="cust-college" class="block text-[11px] font-medium text-[var(--text-muted)]">
                University / College Name
              </label>
              <input
                id="cust-college"
                type="text"
                list="college-presets"
                bind:value={collegeName}
                oninput={() => persistPref(KEY_COLLEGE, collegeName)}
                class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
              />
              <datalist id="college-presets">
                {#each COLLEGE_PRESETS as preset}
                  <option value={preset}></option>
                {/each}
              </datalist>
            </div>

            <div class="space-y-1">
              <label for="cust-subtitle" class="block text-[11px] font-medium text-[var(--text-muted)]">
                Document Title
              </label>
              <input
                id="cust-subtitle"
                type="text"
                bind:value={subtitle}
                class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
              />
            </div>

            <div class="space-y-1">
              <label for="cust-program" class="block text-[11px] font-medium text-[var(--text-muted)]">
                Program
              </label>
              <input
                id="cust-program"
                type="text"
                bind:value={programTitle}
                class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
              />
            </div>

            <div class="space-y-1">
              <label for="cust-sem" class="block text-[11px] font-medium text-[var(--text-muted)]">
                Semester
              </label>
              <input
                id="cust-sem"
                type="text"
                bind:value={semesterTitle}
                class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
              />
            </div>

            <div class="space-y-1">
              <label for="cust-branch" class="block text-[11px] font-medium text-[var(--text-muted)]">
                Branch
              </label>
              <input
                id="cust-branch"
                type="text"
                list="branch-presets"
                bind:value={branchTitle}
                oninput={() => persistPref(KEY_BRANCH, branchTitle)}
                class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
              />
              <datalist id="branch-presets">
                {#each BRANCH_PRESETS as preset}
                  <option value={preset}></option>
                {/each}
              </datalist>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div class="space-y-1">
                <label for="cust-session" class="block text-[11px] font-medium text-[var(--text-muted)]">
                  Session
                </label>
                <input
                  id="cust-session"
                  type="text"
                  bind:value={sessionTitle}
                  class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
                />
              </div>
              <div class="space-y-1">
                <label for="cust-hod" class="block text-[11px] font-medium text-[var(--text-muted)]">
                  Signatory
                </label>
                <input
                  id="cust-hod"
                  type="text"
                  bind:value={signatory}
                  oninput={() => persistPref(KEY_HOD, signatory)}
                  class="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-subtle)] ring-1 ring-slate-300/80 dark:ring-slate-700"
                />
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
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

      <!-- Authentic A4 Formal Preview Sheet (identical on screen, Print, PDF, and DOCX) -->
      <section class="gtu-paper-sheet p-6 sm:p-10 overflow-x-auto">
        <div class="min-w-[600px]">
          <div class="text-center">
            <h2 class="font-bold uppercase tracking-normal leading-tight text-black {previewScale.title}">
              {collegeName || "GUJARAT TECHNOLOGICAL UNIVERSITY"}
            </h2>
            <p class="font-bold uppercase mt-1.5 text-black {previewScale.sub}">
              {subtitle || "GTU EXAMINATION TIMETABLE"}
            </p>
            <div class="mt-3 border-b-[2px] border-black"></div>
          </div>

          <!-- 2x2 Bordered Metadata Table -->
          <table class="w-full mt-4 border-collapse text-black {previewScale.meta}">
            <tbody>
              <tr>
                <th class="border border-black px-3 py-2 text-left font-bold w-[16%]">Program:</th>
                <td class="border border-black px-3 py-2 text-left w-[34%]">{programTitle}</td>
                <th class="border border-black px-3 py-2 text-left font-bold w-[16%]">Semester:</th>
                <td class="border border-black px-3 py-2 text-left w-[34%]">{semesterTitle}</td>
              </tr>
              <tr>
                <th class="border border-black px-3 py-2 text-left font-bold">Branch:</th>
                <td class="border border-black px-3 py-2 text-left">{branchTitle}</td>
                <th class="border border-black px-3 py-2 text-left font-bold">Session:</th>
                <td class="border border-black px-3 py-2 text-left">{sessionTitle}</td>
              </tr>
            </tbody>
          </table>

          <!-- 5-Column Bordered Exam Table -->
          <table class="w-full mt-4 border-collapse text-black {previewScale.table}">
            <thead>
              <tr>
                <th class="border border-black px-2.5 py-2 text-center font-bold w-[9%]">Sr. No.</th>
                <th class="border border-black px-2.5 py-2 text-center font-bold w-[15%]">Date</th>
                <th class="border border-black px-2.5 py-2 text-center font-bold w-[15%]">Day</th>
                <th class="border border-black px-2.5 py-2 text-center font-bold w-[25%]">Time</th>
                <th class="border border-black px-2.5 py-2 text-center font-bold w-[36%]">Subject</th>
              </tr>
            </thead>
            <tbody>
              {#if filteredRecords.length === 0}
                <tr>
                  <td colspan="5" class="border border-black px-3 py-6 text-center text-neutral-600">
                    No subjects matched your current filter. Clear the filter above to show all entries.
                  </td>
                </tr>
              {:else}
                {#each filteredRecords as row, idx (row.subjectCode)}
                  <tr>
                    <td class="border border-black px-2.5 py-2 text-center">{idx + 1}</td>
                    <td class="border border-black px-2.5 py-2 text-center whitespace-nowrap">{row.formattedDate}</td>
                    <td class="border border-black px-2.5 py-2 text-center whitespace-nowrap">{row.dayOfWeek}</td>
                    <td class="border border-black px-2.5 py-2 text-center whitespace-nowrap">{row.examTime}</td>
                    <td class="border border-black px-2.5 py-2 text-left">
                      {row.subjectName} ({row.subjectCode})
                    </td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>

          <!-- Right-Aligned Signatory Block -->
          {#if signatory.trim()}
            <div class="mt-16 flex justify-end pr-2">
              <div class="w-56 text-center">
                <div class="border-t border-black"></div>
                <p class="mt-1.5 font-bold text-black {previewScale.hod}">
                  {signatory.trim()}
                </p>
              </div>
            </div>
          {/if}
        </div>
      </section>
    </div>
  {:else if !loadingRecords && !loadingExams}
    <div class="surface-card p-10 text-center space-y-2 no-print">
      <Icon name="calendar" class="w-8 h-8 mx-auto text-[#0b2d5b]/70 dark:text-[#e0a63b]/80" />
      <p class="font-medium text-sm">Select an exam and semester above to load dates.</p>
      <p class="text-xs text-[var(--text-muted)]">
        Data loads live from the official GTU timetable portal and caches at the edge.
      </p>
    </div>
  {/if}
</div>
