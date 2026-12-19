import { DOWNLOAD_CONFIG } from "../config/download.config";
import type { DownloadFileItem } from "../types/download.types";
import { getFileBytes, saveBytes } from "./paper-engine";

export interface ZipProgress {
  doneFiles: number;
  totalFiles: number;
  failed: string[];
}

function zipName(files: DownloadFileItem[]): string {
  const course = files[0]?.course ?? "GTU";
  const subjects = [...new Set(files.map((f) => f.subject))];
  return `GTU_${course}_${subjects.join("_")}.zip`;
}

export async function downloadFilesAsZip(
  files: DownloadFileItem[],
  onProgress: (p: ZipProgress) => void,
): Promise<ZipProgress> {
  const progress: ZipProgress = {
    doneFiles: 0,
    totalFiles: files.length,
    failed: [],
  };
  const emit = () => onProgress({ ...progress, failed: [...progress.failed] });

  async function* entries() {
    const prefetch = (file: DownloadFileItem) => ({
      file,
      bytes: getFileBytes(file).catch(() => null),
    });
    const windowSize = DOWNLOAD_CONFIG.mergeFetchConcurrency;
    const pending = files.slice(0, windowSize).map(prefetch);
    let nextIndex = pending.length;

    for (let entry = pending.shift(); entry; entry = pending.shift()) {
      const { file, bytes } = entry;
      const blob = await bytes;
      const nextFile = files[nextIndex];
      if (nextFile) {
        pending.push(prefetch(nextFile));
        nextIndex += 1;
      }
      if (blob) {
        yield { name: file.filename, input: blob, lastModified: new Date() };
      } else {
        progress.failed.push(file.filename);
      }
      progress.doneFiles += 1;
      emit();
    }
  }

  const { downloadZip } = await import(/* @vite-ignore */ "https://esm.sh/client-zip@2.5.1");
  const blob = await downloadZip(entries()).blob();
  if (progress.failed.length === files.length) {
    throw new Error("None of the selected files could be downloaded. Retry.");
  }
  saveBytes(blob, zipName(files), "application/zip");
  return progress;
}
