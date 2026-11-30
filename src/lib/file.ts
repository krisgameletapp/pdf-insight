export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type FileCheck = { ok: true } | { ok: false; message: string };

/** Cheap checks done before reading the file: extension/MIME and size. */
export function checkFileMeta(file: Pick<File, 'name' | 'type' | 'size'>): FileCheck {
  const looksLikePdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!looksLikePdf) return { ok: false, message: 'Obsługiwane są tylko pliki PDF.' };
  if (file.size === 0) return { ok: false, message: 'Plik jest pusty.' };
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: `Plik jest za duży (${formatBytes(file.size)}). Limit to 10 MB.` };
  }
  return { ok: true };
}

/** Real PDFs start with the "%PDF-" signature — guards against renamed files. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d];
  return sig.every((b, i) => bytes[i] === b);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** File name used for the exported JSON, e.g. "umowa.pdf" -> "umowa.insight.json". */
export function jsonFileName(pdfName: string): string {
  const base = pdfName.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}._-]+/gu, '_') || 'dokument';
  return `${base}.insight.json`;
}
