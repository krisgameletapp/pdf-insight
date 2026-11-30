import { useCallback, useRef, useState } from 'react';
import { analyzeDocument, ApiError } from '../api/analyze';
import { checkFileMeta } from './file';
import { extractPdfText, PdfReadError, type ExtractedPdf } from './pdf';
import type { AnalysisResult } from './schema';

export type Phase =
  | { status: 'idle' }
  | { status: 'reading'; fileName: string }
  | { status: 'analyzing'; fileName: string; pages: number; startedAt: number }
  | { status: 'done'; result: AnalysisResult }
  | { status: 'error'; message: string; canRetry: boolean };

/**
 * Orchestrates: validate file -> extract text (browser) -> analyse (backend).
 * `currentFile` is what "Spróbuj ponownie" re-runs; `cache` holds its extracted
 * text so a retry after a network/AI error skips re-reading the PDF.
 */
export function useAnalysis(onResult: (result: AnalysisResult) => void) {
  const [phase, setPhase] = useState<Phase>({ status: 'idle' });
  const currentFile = useRef<File | null>(null);
  const cache = useRef<{ file: File; pdf: ExtractedPdf } | null>(null);
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(
    async (file: File) => {
      controller.current?.abort();
      const ctrl = new AbortController();
      controller.current = ctrl;
      currentFile.current = file;

      try {
        let pdf = cache.current?.file === file ? cache.current.pdf : null;
        if (!pdf) {
          setPhase({ status: 'reading', fileName: file.name });
          pdf = await extractPdfText(file, ctrl.signal);
          if (ctrl.signal.aborted) return;
          cache.current = { file, pdf };
        }

        setPhase({
          status: 'analyzing',
          fileName: file.name,
          pages: pdf.pages,
          startedAt: Date.now(),
        });
        const result = await analyzeDocument(
          {
            fileName: file.name,
            pages: pdf.pages,
            text: pdf.text,
            images: pdf.images,
            skippedPages: pdf.skippedPages,
          },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        setPhase({ status: 'done', result });
        onResult(result);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        if (err instanceof PdfReadError) {
          // Reading the same file again will fail the same way — offer a new file instead.
          setPhase({ status: 'error', message: err.message, canRetry: false });
        } else if (err instanceof ApiError) {
          setPhase({ status: 'error', message: err.message, canRetry: err.retryable });
        } else {
          setPhase({
            status: 'error',
            message: 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.',
            canRetry: true,
          });
        }
      }
    },
    [onResult],
  );

  const start = useCallback(
    (file: File) => {
      controller.current?.abort();
      const check = checkFileMeta(file);
      if (!check.ok) {
        currentFile.current = null;
        setPhase({ status: 'error', message: check.message, canRetry: false });
        return;
      }
      void run(file);
    },
    [run],
  );

  const retry = useCallback(() => {
    if (currentFile.current) void run(currentFile.current);
  }, [run]);

  const reset = useCallback(() => {
    controller.current?.abort();
    setPhase({ status: 'idle' });
  }, []);

  const show = useCallback((result: AnalysisResult) => {
    controller.current?.abort();
    setPhase({ status: 'done', result });
  }, []);

  return { phase, start, retry, reset, show };
}
