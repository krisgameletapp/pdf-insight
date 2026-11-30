import type { AiOutput } from './schema';

/**
 * Anti-hallucination check: an amount is kept only if its number literally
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
