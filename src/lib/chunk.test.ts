import { describe, expect, it } from 'vitest';
import { mergeChunkResults, splitIntoChunks, uniqueStrings } from './chunk';
import type { AiOutput } from './schema';

describe('splitIntoChunks', () => {
  it('returns a single chunk for short text', () => {
    expect(splitIntoChunks('  krótki tekst  ', 100)).toEqual(['krótki tekst']);
  });

  it('returns no chunks for empty text', () => {
    expect(splitIntoChunks('   ', 100)).toEqual([]);
  });

  it('never exceeds the limit and loses no words', () => {
    const text = Array.from({ length: 200 }, (_, i) => `Zdanie numer ${i}.`).join(' ');
    const chunks = splitIntoChunks(text, 300);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(300);
    expect(chunks.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
  });

  it('prefers paragraph boundaries', () => {
    const a = 'A'.repeat(60);
    const b = 'B'.repeat(60);
    expect(splitIntoChunks(`${a}\n\n${b}`, 100)).toEqual([a, b]);
  });

  it('hard-cuts a single very long word', () => {
    const chunks = splitIntoChunks('x'.repeat(250), 100);
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 50]);
  });
});

describe('uniqueStrings', () => {
  it('dedupes case- and whitespace-insensitively, keeping first spelling', () => {
    expect(uniqueStrings(['ACME  sp. z o.o.', 'acme sp. z o.o.', 'Beta', ' '])).toEqual([
      'ACME  sp. z o.o.',
      'Beta',
    ]);
  });
});

const part = (over: Partial<AiOutput>): AiOutput => ({
  language: 'pl',
  type: 'umowa',
  title: null,
  date: null,
  summary: 'S.',
  keyPoints: ['k'],
  entities: { organizations: [], people: [] },
  amounts: [],
  dates: [],
  keywords: [],
  ...over,
});

describe('mergeChunkResults', () => {
  it('returns the only part unchanged', () => {
    const p = part({ title: 'T' });
    expect(mergeChunkResults([p])).toBe(p);
  });

  it('merges lists without duplicates and takes the first known title/date', () => {
    const merged = mergeChunkResults([
      part({
        title: null,
        entities: { organizations: ['Firma A'], people: ['Jan Kowalski'] },
        amounts: [{ value: 100, currency: 'PLN', context: 'zaliczka' }],
      }),
      part({
        title: 'Umowa',
        date: '2026-01-02',
        entities: { organizations: ['firma a', 'Firma B'], people: [] },
        amounts: [
          { value: 100, currency: 'PLN', context: 'Zaliczka' },
          { value: 50, currency: 'EUR', context: 'kara' },
        ],
      }),
    ]);
    expect(merged.title).toBe('Umowa');
    expect(merged.date).toBe('2026-01-02');
    expect(merged.entities.organizations).toEqual(['Firma A', 'Firma B']);
    expect(merged.entities.people).toEqual(['Jan Kowalski']);
    expect(merged.amounts).toHaveLength(2);
  });

  it('picks the majority language and type', () => {
    const merged = mergeChunkResults([
      part({ language: 'en', type: 'inne' }),
      part({ language: 'pl', type: 'umowa' }),
      part({ language: 'pl', type: 'umowa' }),
    ]);
    expect(merged.language).toBe('pl');
    expect(merged.type).toBe('umowa');
  });

  it('throws on empty input', () => {
    expect(() => mergeChunkResults([])).toThrow();
  });
});
