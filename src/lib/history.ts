import { z } from 'zod';
import { AnalysisResultSchema, type AnalysisResult } from './schema';

const STORAGE_KEY = 'pdf-insight:history:v1';
export const HISTORY_LIMIT = 10;

const EntrySchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  result: AnalysisResultSchema,
});

export type HistoryEntry = z.infer<typeof EntrySchema>;

/** Reads history, silently dropping entries that no longer match the schema. */
export function loadHistory(storage?: Storage): HistoryEntry[] {
  try {
    // Resolved inside try: accessing localStorage throws when storage is blocked.
    const raw: unknown = JSON.parse((storage ?? localStorage).getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      const parsed = EntrySchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

/** Prepends a result and keeps the newest HISTORY_LIMIT entries. Returns the new list. */
export function addToHistory(
  result: AnalysisResult,
  current: readonly HistoryEntry[],
  storage?: Storage,
): HistoryEntry[] {
  const entry: HistoryEntry = {
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    result,
  };
  const next = [entry, ...current].slice(0, HISTORY_LIMIT);
  persist(next, storage);
  return next;
}

export function clearHistory(storage?: Storage): void {
  try {
    (storage ?? localStorage).removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode) — nothing to clear */
  }
}

function persist(entries: readonly HistoryEntry[], storage?: Storage): void {
  try {
    (storage ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* quota exceeded or storage disabled — history is a nice-to-have */
  }
}
