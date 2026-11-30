import type { AiOutput } from './schema';

/**
 * Anti-hallucination checks. An amount is kept only if its number literally
 * appears in the source text (in any common formatting: "12 500,00", "12.500,00",
 * "12500", "4,2 mln"). Collapses digit separators, then searches digit runs.
 */
export function collapseDigitSeparators(text: string): string {
  let prev = '';
  let out = text;
  while (out !== prev) {
    prev = out;
    out = out.replace(/(\d)[\s\u00a0\u202f.,'\u2019](?=\d)/g, '$1');
  }
  return out;
}

function digitCandidates(value: number): string[] {
  const abs = Math.abs(value);
  const out = new Set<string>();
  const add = (n: number) => {
    out.add(n.toFixed(2).replace('.', '')); // 12500 -> "1250000"
    if (Number.isInteger(n)) out.add(String(n)); // 12500 -> "12500"
    const short = String(Number(n.toFixed(2))).replace('.', ''); // 4.2 -> "42"
    out.add(short);
  };
  add(abs);
  // "4,2 mln zł", "250 tys. zł"
  if (abs >= 1_000_000) add(abs / 1_000_000);
  if (abs >= 1_000) add(abs / 1_000);
  return [...out].filter((c) => c.length > 0);
}

export function isAmountInText(value: number, collapsedText: string): boolean {
  return digitCandidates(value).some((digits) =>
    new RegExp(`(?<!\\d)${digits}(?!\\d)`).test(collapsedText),
  );
}

/** Removes amounts whose value cannot be found in the source text. */
export function groundAmounts(
  amounts: AiOutput['amounts'],
  sourceText: string,
): { kept: AiOutput['amounts']; dropped: number } {
  const collapsed = collapseDigitSeparators(sourceText);
  const kept = amounts.filter((a) => isAmountInText(a.value, collapsed));
  return { kept, dropped: amounts.length - kept.length };
}

const PL_MONTHS = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
];
const EN_MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** Lower-cases and collapses whitespace so "12  marca\n2026" matches "12 marca 2026". */
export function normalizeForDates(text: string): string {
  return text.toLocaleLowerCase('pl').replace(/[\s\u00a0\u202f]+/g, ' ');
}

/**
 * True if an ISO date (YYYY-MM-DD) is written in the text with an explicit day:
 * 12.03.2026, 12/03/2026, 12-03-2026, 2026-03-12, 12 marca 2026, March 12, 2026, 12 March 2026.
 * A month alone ("wrzesień 2025") does not count — the model must not invent a day.
 */
export function isDateInText(iso: string, normalizedText: string): boolean {
  const [y, m, d] = iso.split('-');
  const day = String(Number(d));
  const month = String(Number(m));
  const dd = `0?${day}`;
  const mm = `0?${month}`;
  const pl = PL_MONTHS[Number(m) - 1];
  const en = EN_MONTHS[Number(m) - 1];
  const patterns = [
    `(?<!\\d)${dd}\\s?[./-]\\s?${mm}\\s?[./-]\\s?${y}(?!\\d)`,
    `(?<!\\d)${y}-${m}-${d}(?!\\d)`,
    `(?<!\\d)${dd}\\.? ${pl} ${y}(?!\\d)`,
    `(?<!\\d)${dd}\\.? ${en},? ${y}(?!\\d)`,
    `${en} ${dd}(?:st|nd|rd|th)?,? ${y}(?!\\d)`,
  ];
  return patterns.some((p) => new RegExp(p, 'u').test(normalizedText));
}

/** Removes dates whose day is not explicitly written in the source text. */
export function groundDates(
  dates: AiOutput['dates'],
  sourceText: string,
): { kept: AiOutput['dates']; dropped: number } {
  const normalized = normalizeForDates(sourceText);
  const kept = dates.filter((d) => isDateInText(d.date, normalized));
  return { kept, dropped: dates.length - kept.length };
}

/** Same check for a single nullable date (document.date). */
export function groundDate(date: string | null, sourceText: string): string | null {
  return date && isDateInText(date, normalizeForDates(sourceText)) ? date : null;
}
