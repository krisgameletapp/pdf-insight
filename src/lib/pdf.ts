import type { PDFPageProxy } from 'pdfjs-dist';
import { hasPdfSignature } from './file';
import { MAX_SCAN_PAGES, type PageImage } from './schema';

export interface ExtractedPdf {
  pages: number;
  text: string;
  /** Scanned pages (no text layer) rendered to JPEG for OCR by the multimodal model. */
  images: PageImage[];
  /** Scanned pages that exceeded MAX_SCAN_PAGES and were not analysed. */
  skippedPages: number[];
}

export class PdfReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfReadError';
  }
}

/** A page with fewer visible characters than this is treated as a scan. */
const MIN_PAGE_CHARS = 25;
/** Rendered width of a scanned page — enough for OCR, small enough to upload quickly. */
const SCAN_WIDTH_PX = 1400;
const SCAN_JPEG_QUALITY = 0.72;
const SCAN_MARK = ': skan —';

/** pdf.js runtime assets copied to public/pdfjs by scripts/copy-pdfjs-assets.mjs. */
const assetUrl = (dir: string) => `${import.meta.env.BASE_URL}pdfjs/${dir}/`;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

/**
 * Extracts the text layer in the browser. pdf.js is loaded lazily so the first
 * screen stays light; the worker URL goes through Vite (`?url`), which makes it
 * respect `base` on GitHub Pages. Pages without text are rendered to images for OCR.
 */
export async function extractPdfText(file: File, signal?: AbortSignal): Promise<ExtractedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) {
    throw new PdfReadError('To nie jest prawidłowy plik PDF.');
  }

  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  throwIfAborted(signal);

  // pdf.js >= 6.2.108 fixes GHSA-hq66-cqwq-w95j (JS execution from a crafted PDF).
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    iccUrl: assetUrl('iccs'),
  });
  const onAbort = () => void loadingTask.destroy();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    let doc;
    try {
      doc = await loadingTask.promise;
    } catch (err) {
      throwIfAborted(signal);
      if (err instanceof Error && err.name === 'PasswordException') {
        throw new PdfReadError('Plik jest zabezpieczony hasłem. Wgraj wersję bez hasła.');
      }
      throw new PdfReadError('Nie udało się odczytać pliku PDF. Plik może być uszkodzony.');
    }

    const pageTexts: string[] = [];
    const images: PageImage[] = [];
    const skippedPages: number[] = [];

    for (let n = 1; n <= doc.numPages; n++) {
      throwIfAborted(signal);
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let pageText = '';
      for (const item of content.items) {
        if ('str' in item) pageText += item.str + (item.hasEOL ? '\n' : '');
      }
      pageText = normalizeWhitespace(pageText);

      if (pageText.replace(/\s/g, '').length >= MIN_PAGE_CHARS) {
        pageTexts.push(`[Strona ${n}]\n${pageText}`);
      } else if (images.length < MAX_SCAN_PAGES) {
        // Placeholder keeps page order visible to the model; the image carries the content.
        pageTexts.push(`[Strona ${n}${SCAN_MARK} treść na załączonym obrazie]`);
        images.push({ page: n, data: await renderPageToJpeg(page) });
      } else {
        skippedPages.push(n);
      }
      page.cleanup();
    }
    throwIfAborted(signal);

    const hasText = pageTexts.some((t) => !t.includes(SCAN_MARK));
    if (!hasText && images.length === 0) {
      throw new PdfReadError('Nie znaleziono w dokumencie tekstu do analizy.');
    }
    if (!hasText && skippedPages.length > 0) {
      throw new PdfReadError(
        `Dokument jest skanem (${doc.numPages} str.). Bez warstwy tekstowej obsługujemy maks. ${MAX_SCAN_PAGES} strony.`,
      );
    }
    return { pages: doc.numPages, text: pageTexts.join('\n\n').trim(), images, skippedPages };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await loadingTask.destroy();
  }
}

/** Renders a page to a base64 JPEG (without the data: prefix). */
async function renderPageToJpeg(page: PDFPageProxy): Promise<string> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, SCAN_WIDTH_PX / base.width) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);
  canvas.width = canvas.height = 0;
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

export function normalizeWhitespace(text: string): string {
  return text
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
