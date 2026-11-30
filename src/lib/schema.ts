import { z } from 'zod';

/**
 * Single source of truth for the analysis result.
 * Shared by the React app (validation before render) and the Cloudflare Worker
 * (validation of the LLM output before it leaves the backend).
 */

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** ISO 8601 calendar date (YYYY-MM-DD) that actually exists, e.g. rejects 2026-02-30. */
export const isoDate = z
  .string()
  .regex(ISO_DATE, 'Data musi mieć format RRRR-MM-DD')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, 'Nieistniejąca data');

/** ISO 639-1: two lowercase letters. */
export const languageCode = z.string().regex(/^[a-z]{2}$/, 'Kod języka ISO 639-1');

/** ISO 4217: three uppercase letters. */
export const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Kod waluty ISO 4217');

const nonEmpty = z.string().trim().min(1);

export const AmountSchema = z.object({
  value: z.number().finite(),
  currency: currencyCode,
  context: nonEmpty,
});

/**
 * Added field (the brief allows adding, not removing): splits dates into
 * "key" (deadlines, periods, payments, signing/issue) and "reference" (dates that only
 * identify other acts/documents, e.g. a statute's date). Optional for older history entries.
 */
export const DATE_CATEGORIES = ['key', 'reference'] as const;

export const DateEntrySchema = z.object({
  date: isoDate,
  context: nonEmpty,
  category: z.enum(DATE_CATEGORIES).optional(),
});

export type DateEntry = z.infer<typeof DateEntrySchema>;

/** Entries without a category (older results) are treated as key dates. */
export function splitDates(dates: readonly DateEntry[]): {
  key: DateEntry[];
  reference: DateEntry[];
} {
  return {
    key: dates.filter((d) => d.category !== 'reference'),
    reference: dates.filter((d) => d.category === 'reference'),
  };
}

export const EntitiesSchema = z.object({
  organizations: z.array(nonEmpty),
  people: z.array(nonEmpty),
});

/** Fields produced by the language model (everything except file facts). */
export const AiOutputSchema = z.object({
  language: languageCode,
  type: z.enum(DOCUMENT_TYPES),
  title: nonEmpty.nullable(),
  date: isoDate.nullable(),
  summary: nonEmpty,
  keyPoints: z.array(nonEmpty).min(3).max(7),
  entities: EntitiesSchema,
  amounts: z.array(AmountSchema),
  dates: z.array(DateEntrySchema),
  keywords: z.array(nonEmpty),
  /** Internal: verbatim text the model read from attached scans; used for grounding, never returned. */
  transcription: z.string().nullable().optional(),
});

export type AiOutput = z.infer<typeof AiOutputSchema>;

/** Extra, optional metadata (the brief allows adding fields, never removing). */
export const MetaSchema = z.object({
  model: z.string(),
  chunks: z.number().int().positive(),
  analyzedAt: z.string(),
  /** Pages without a text layer that were read from images (OCR by the model). */
  ocrPages: z.array(z.number().int().positive()).optional(),
  /** Scanned pages that were NOT analysed (over the OCR limit). */
  skippedPages: z.array(z.number().int().positive()).optional(),
});

export type Meta = z.infer<typeof MetaSchema>;

/** Public result format — section 04 of the brief. */
export const AnalysisResultSchema = z.object({
  document: z.object({
    fileName: nonEmpty,
    pages: z.number().int().positive(),
    language: languageCode,
    type: z.enum(DOCUMENT_TYPES),
    title: nonEmpty.nullable(),
    date: isoDate.nullable(),
  }),
  summary: nonEmpty,
  keyPoints: z.array(nonEmpty).min(3).max(7),
  entities: EntitiesSchema,
  amounts: z.array(AmountSchema),
  dates: z.array(DateEntrySchema),
  keywords: z.array(nonEmpty),
  meta: MetaSchema.optional(),
});

export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

/** Max scanned pages sent as images for OCR per document. */
export const MAX_SCAN_PAGES = 4;
/** ~1.5 MB of base64 per page image. */
const MAX_IMAGE_B64 = 2_000_000;

export const PageImageSchema = z.object({
  page: z.number().int().positive(),
  data: z
    .string()
    .max(MAX_IMAGE_B64)
    .regex(/^[A-Za-z0-9+/]+=*$/, 'base64'),
});

export type PageImage = z.infer<typeof PageImageSchema>;

/** Request body sent from the browser to the Worker. */
export const AnalyzeRequestSchema = z.object({
  fileName: nonEmpty.max(255),
  pages: z.number().int().positive().max(2000),
  text: z.string().trim().min(1),
  images: z.array(PageImageSchema).max(MAX_SCAN_PAGES).default([]),
  skippedPages: z.array(z.number().int().positive()).max(2000).default([]),
});

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

/** Counts sentences roughly; used to keep the summary within 3–5 sentences. */
export function countSentences(text: string): number {
  return text
    .split(/(?<=[.!?…])\s+(?=[\p{Lu}\d"„(])/u)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

/** Assembles the public result from file facts + validated model output. */
export function buildResult(
  file: { fileName: string; pages: number },
  ai: AiOutput,
  meta?: z.infer<typeof MetaSchema>,
): AnalysisResult {
  return {
    document: {
      fileName: file.fileName,
      pages: file.pages,
      language: ai.language,
      type: ai.type,
      title: ai.title,
      date: ai.date,
    },
    summary: ai.summary,
    keyPoints: ai.keyPoints,
    entities: ai.entities,
    amounts: ai.amounts,
    dates: ai.dates,
    keywords: ai.keywords,
    ...(meta ? { meta } : {}),
  };
}
