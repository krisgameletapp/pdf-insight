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

/**
 * Extracts the text layer in the browser. pdf.js is loaded lazily so the first
 * screen stays light; the worker URL goes through Vite (`?url`), which makes it
 * respect `base` on GitHub Pages.
 */
export async function extractPdfText(file: File): Promise<ExtractedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) {
    throw new PdfReadError('To nie jest prawidłowy plik PDF.');
  }

  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  let doc;
  try {
    doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
  } catch (err) {
    if (err instanceof Error && err.name === 'PasswordException') {
      throw new PdfReadError('Plik jest zabezpieczony hasłem. Wgraj wersję bez hasła.');
    }
    throw new PdfReadError('Nie udało się odczytać pliku PDF. Plik może być uszkodzony.');
  }

  try {
    const pageTexts: string[] = [];
    const images: PageImage[] = [];
    const skippedPages: number[] = [];

    for (let n = 1; n <= doc.numPages; n++) {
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
        pageTexts.push(`[Strona ${n}: skan — treść na załączonym obrazie]`);
        images.push({ page: n, data: await renderPageToJpeg(page) });
      } else {
        skippedPages.push(n);
      }
      page.cleanup();
    }

    const text = pageTexts.join('\n\n').trim();
    const hasText = pageTexts.some((t) => !t.includes(': skan —'));
    if (!hasText && images.length === 0) {
      throw new PdfReadError('Nie znaleziono w dokumencie tekstu do analizy.');
    }
    if (!hasText && skippedPages.length > 0) {
      throw new PdfReadError(
        `Dokument jest skanem (${doc.numPages} str.). Bez warstwy tekstowej obsługujemy maks. ${MAX_SCAN_PAGES} strony.`,
      );
    }
    return { pages: doc.numPages, text, images, skippedPages };
  } finally {
    await doc.destroy();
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
