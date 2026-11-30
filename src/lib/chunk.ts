import type { AiOutput } from './schema';

/**
 * Splits long text into chunks of at most `maxChars`, preferring paragraph,
 * then sentence, then word boundaries so that no fact is cut in half.
 */
export function splitIntoChunks(text: string, maxChars: number): string[] {
  if (maxChars <= 0) throw new Error('maxChars must be positive');
  const clean = text.trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];

  const chunks: string[] = [];
  let rest = clean;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    const cut = findCut(window);
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function findCut(window: string): number {
  const minimum = Math.floor(window.length * 0.5);
  const candidates = [/\n\s*\n/g, /[.!?…]\s/g, /\s/g];
  for (const pattern of candidates) {
    let last = -1;
    for (const match of window.matchAll(pattern)) {
      last = match.index + match[0].length;
    }
    if (last >= minimum) return last;
  }
  return window.length;
}

/** Case- and whitespace-insensitive de-duplication that keeps the first spelling. */
export function uniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLocaleLowerCase().replace(/\s+/g, ' ');
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/** Most frequent non-null value; ties resolved by first occurrence. */
function mostCommon<T>(values: readonly (T | null)[]): T | null {
  const counts = new Map<T, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: T | null = null;
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}

/**
 * Deterministically merges per-chunk extractions. Narrative fields
 * (summary, keyPoints) are rewritten afterwards by a separate LLM call.
 */
export function mergeChunkResults(parts: readonly AiOutput[]): AiOutput {
  if (parts.length === 0) throw new Error('Nothing to merge');
  if (parts.length === 1) return parts[0];

  const first = parts[0];
  const amountKey = (a: AiOutput['amounts'][number]) =>
    `${a.value}|${a.currency}|${a.context.toLocaleLowerCase()}`;
  const dateKey = (d: AiOutput['dates'][number]) => `${d.date}|${d.context.toLocaleLowerCase()}`;

  return {
    language: mostCommon(parts.map((p) => p.language)) ?? first.language,
    type: mostCommon(parts.map((p) => p.type)) ?? first.type,
    title: parts.find((p) => p.title !== null)?.title ?? null,
    date: parts.find((p) => p.date !== null)?.date ?? null,
    summary: parts.map((p) => p.summary).join(' '),
    keyPoints: parts.flatMap((p) => p.keyPoints),
    entities: {
      organizations: uniqueStrings(parts.flatMap((p) => p.entities.organizations)),
      people: uniqueStrings(parts.flatMap((p) => p.entities.people)),
    },
    amounts: dedupeBy(
      parts.flatMap((p) => p.amounts),
      amountKey,
    ),
    dates: dedupeBy(
      parts.flatMap((p) => p.dates),
      dateKey,
    ),
    keywords: uniqueStrings(parts.flatMap((p) => p.keywords)).slice(0, 15),
    transcription:
      parts
        .map((p) => p.transcription ?? '')
        .join('\n')
        .trim() || null,
  };
}

function dedupeBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
