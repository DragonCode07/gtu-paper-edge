<script lang="ts">
  import Icon from "./Icon.svelte";
  import { celebrate } from "../lib/celebrate";
  import {
    downloadSingleFile,
    formatBytes,
    getPdfViewUrl,
    mergeSelectedFiles,
  } from "../lib/paper-engine";
  import { downloadFilesAsZip } from "../lib/zip-client";
  import type { DownloadFileItem } from "../types/download.types";

  let {
    files,
    failed,
    pendingCount,
    processingTime,
    course,
    onRetryFailed,
  }: {
    files: DownloadFileItem[];
    failed: string[];
    pendingCount: number;
    processingTime: string;
    course: string;
    onRetryFailed: (subjects: string[]) => void;
  } = $props();

  let selectedKeys = $state<string[]>([]);
  let busyKey = $state<string | null>(null);
  let bulkAction = $state<string | null>(null);
  let bulkError = $state<string | null>(null);

  const fileKey = (f: DownloadFileItem) => `${f.subject}:${f.format}:${f.filename}`;

  const groupedBySubject = $derived.by(() => {
    const map = new Map<string, DownloadFileItem[]>();
    for (const f of files) {
      const list = map.get(f.subject) ?? [];
      list.push(f);
      map.set(f.subject, list);
    }
    return [...map.entries()];
  });

  const selectedFiles = $derived(
    files.filter((f) => selectedKeys.includes(fileKey(f))),
  );

  const allSelected = $derived(
    files.length > 0 && selectedKeys.length === files.length,
  );

  function toggleOne(f: DownloadFileItem) {
    const key = fileKey(f);
    if (selectedKeys.includes(key)) {
      selectedKeys = selectedKeys.filter((k) => k !== key);
    } else {
      selectedKeys = [...selectedKeys, key];
    }
  }

  function toggleAll() {
    if (allSelected) {
      selectedKeys = [];
    } else {
      selectedKeys = files.map(fileKey);
    }
  }

  async function handleSingleDownload(f: DownloadFileItem) {
    const key = fileKey(f);
    busyKey = key;
    bulkError = null;
    try {
      await downloadSingleFile(f);
      celebrate();
    } catch (err) {
      bulkError =
        err instanceof Error ? err.message : `Could not download ${f.filename}.`;
    } finally {
      busyKey = null;
    }
  }

  async function handleBulkIndividual() {
    if (selectedFiles.length === 0) return;
    bulkAction = `Downloading 0/${selectedFiles.length}...`;
    bulkError = null;
    let done = 0;
    try {
      for (const f of selectedFiles) {
        await downloadSingleFile(f);
        done += 1;
        bulkAction = `Downloading ${done}/${selectedFiles.length}...`;
      }
      celebrate();
    } catch (err) {
      bulkError = err instanceof Error ? err.message : "Download failed. Retry.";
    } finally {
      bulkAction = null;
    }
  }

  async function handleBulkMerge() {
    if (selectedFiles.length < 2) return;
    bulkAction = `Merging ${selectedFiles.length} PDFs...`;
    bulkError = null;
    try {
      await mergeSelectedFiles(selectedFiles, course);
      celebrate();
    } catch (err) {
      bulkError = err instanceof Error ? err.message : "PDF merge failed. Retry.";
    } finally {
      bulkAction = null;
    }
  }

  async function handleBulkZip() {
    if (selectedFiles.length === 0) return;
    bulkAction = `Packing 0/${selectedFiles.length} into ZIP...`;
    bulkError = null;
    try {
      await downloadFilesAsZip(selectedFiles, (p) => {
        bulkAction = `Packing ${p.doneFiles}/${p.totalFiles} into ZIP...`;
      });
      celebrate();
    } catch (err) {
      bulkError = err instanceof Error ? err.message : "ZIP export failed. Retry.";
    } finally {
      bulkAction = null;
    }
  }

  function badgeLabel(format: DownloadFileItem["format"]): string {
    switch (format) {
      case "SYLLABUS":
        return "Syllabus";
      case "SINGLE":
        return "Paper";
      case "MERGED_SUMMER":
        return "Summer Merge";
      case "MERGED_WINTER":
        return "Winter Merge";
      case "MERGED_ALL":
        return "All Merged";
    }
  }
</script>

<section class="space-y-5">
  <!-- Summary & Bulk Toolbar -->
  <div class="surface-card p-4 sm:p-5 flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <button
          type="button"
          onclick={toggleAll}
          disabled={files.length === 0}
          class="btn-secondary px-3 py-1.5 text-xs"
        >
          {#if allSelected}
            <Icon name="check-square" class="w-4 h-4 text-[#0b2d5b] dark:text-[#e0a63b]" />
            Deselect all
          {:else}
            <Icon name="square" class="w-4 h-4" />
            Select all ({files.length})
          {/if}
        </button>

        <span class="text-xs text-[var(--text-secondary)] font-mono-code">
          {#if pendingCount > 0}
            Checking {pendingCount} subject{pendingCount > 1 ? "s" : ""}...
          {:else}
            {files.length} file{files.length === 1 ? "" : "s"} found in {processingTime}
          {/if}
        </span>
      </div>

      {#if selectedFiles.length > 0}
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onclick={handleBulkIndividual}
            disabled={bulkAction !== null}
            class="btn-secondary px-3 py-1.5 text-xs"
          >
            <Icon name="download" class="w-3.5 h-3.5" />
            Download ({selectedFiles.length})
          </button>

          {#if selectedFiles.length >= 2}
            <button
              type="button"
              onclick={handleBulkMerge}
              disabled={bulkAction !== null}
              class="btn-primary px-3.5 py-1.5 text-xs"
            >
              <Icon name="layers" class="w-3.5 h-3.5" />
              Merge selected
            </button>
          {/if}

          <button
            type="button"
            onclick={handleBulkZip}
            disabled={bulkAction !== null}
            class="btn-secondary px-3 py-1.5 text-xs"
          >
            <Icon name="archive" class="w-3.5 h-3.5" />
            Download ZIP
          </button>
        </div>
      {/if}
    </div>

    {#if bulkAction}
      <div class="flex items-center gap-2 text-xs text-[#0b2d5b] dark:text-[#e0a63b] font-medium">
        <Icon name="loader" class="w-3.5 h-3.5 animate-spin" />
        <span>{bulkAction}</span>
      </div>
    {/if}

    {#if bulkError}
      <div class="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3 py-2 rounded-lg">
        <Icon name="alert" class="w-4 h-4 shrink-0" />
        <span>{bulkError}</span>
      </div>
    {/if}
  </div>

  <!-- Failed subjects notice with targeted retry -->
  {#if failed.length > 0}
    <div class="surface-card p-4 border-l-4 border-[#c88a1e] flex flex-wrap items-center justify-between gap-3">
      <div class="text-sm">
        <p class="font-semibold">No papers found for {failed.join(", ")}</p>
        <p class="text-xs text-[var(--text-secondary)] mt-0.5">
          Check the course code ({course}) and subject code spelling, or retry the lookup.
        </p>
      </div>
      <button
        type="button"
        onclick={() => onRetryFailed(failed)}
        class="btn-secondary px-3.5 py-2 text-xs"
      >
        Retry {failed.join(", ")}
      </button>
    </div>
  {/if}

  <!-- Grouped Subject Cards -->
  {#each groupedBySubject as [subject, subjectFiles] (subject)}
    <div class="surface-card overflow-hidden">
      <div class="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between bg-[var(--bg-subtle)]/50">
        <div class="flex items-center gap-2.5">
          <span class="font-mono-code font-semibold text-sm px-2.5 py-0.5 rounded-md bg-[#0b2d5b]/10 text-[#0b2d5b] dark:bg-[#e0a63b]/15 dark:text-[#f7d27a]">
            {subject}
          </span>
          <span class="text-xs text-[var(--text-muted)]">
            {course} · {subjectFiles.length} file{subjectFiles.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      <div class="divide-y divide-slate-200/70 dark:divide-slate-800/80">
        {#each subjectFiles as f (fileKey(f))}
          {@const key = fileKey(f)}
          {@const checked = selectedKeys.includes(key)}
          {@const isMerged = f.format.startsWith("MERGED_")}
          <div class="px-4 sm:px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/60 transition-colors duration-200">
            <label class="flex items-center gap-3 min-w-0 cursor-pointer flex-1">
              <input
                type="checkbox"
                checked={checked}
                onchange={() => toggleOne(f)}
                class="w-4 h-4 rounded accent-[#0b2d5b] cursor-pointer shrink-0"
              />
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-mono-code text-sm font-medium truncate">
                    {f.filename}
                  </span>
                  <span
                    class="text-[11px] font-medium px-2 py-0.5 rounded-md {f.format === 'SYLLABUS'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : isMerged
                        ? 'bg-[#c88a1e]/15 text-[#94620d] dark:text-[#f7d27a]'
                        : 'bg-slate-500/12 text-[var(--text-secondary)]'}"
                  >
                    {badgeLabel(f.format)}
                  </span>
                </div>
                <p class="text-xs text-[var(--text-muted)] mt-0.5">
                  {f.detail ?? ""}
                  {#if f.sizeBytes}
                    · <span class="font-mono-code">{formatBytes(f.sizeBytes)}</span>
                  {/if}
                </p>
              </div>
            </label>

            <div class="flex items-center gap-2 shrink-0">
              {#if !isMerged}
                <a
                  href={getPdfViewUrl(f)}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn-secondary px-3 py-1.5 text-xs"
                >
                  <Icon name="external" class="w-3.5 h-3.5" />
                  Open PDF
                </a>
              {/if}

              <button
                type="button"
                onclick={() => handleSingleDownload(f)}
                disabled={busyKey === key}
                class="btn-primary px-3 py-1.5 text-xs"
              >
                {#if busyKey === key}
                  <Icon name="loader" class="w-3.5 h-3.5 animate-spin" />
                  Preparing...
                {:else}
                  <Icon name="download" class="w-3.5 h-3.5" />
                  {isMerged ? "Merge & save" : "Download PDF"}
                {/if}
              </button>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/each}
</section>
