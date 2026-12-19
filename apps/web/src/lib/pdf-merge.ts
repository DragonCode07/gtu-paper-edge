export async function mergePdfParts(parts: ArrayBuffer[]): Promise<Uint8Array> {
  const { PDFDocument } = await import(/* @vite-ignore */ "https://esm.sh/@cantoo/pdf-lib@2.11.1");
  const merged = await PDFDocument.create();

  for (const part of parts) {
    const doc = await PDFDocument.load(part, { ignoreEncryption: true });
    const copied = await merged.copyPages(doc, doc.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }

  if (merged.getPageCount() === 0) {
    throw new Error("None of these PDFs could be merged.");
  }
  return merged.save();
}

export async function mergePdfs(parts: Uint8Array[]): Promise<Uint8Array> {
  const buffers = parts.map((chunk) =>
    chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer,
  );
  return mergePdfParts(buffers);
}
