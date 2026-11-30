import { describe, expect, it } from 'vitest';
import {
  AiOutputSchema,
  AnalysisResultSchema,
  AnalyzeRequestSchema,
  buildResult,
  countSentences,
  splitDates,
  type AiOutput,
} from './schema';

/** The example from section 04 of the brief, with a 3-sentence summary. */
const briefExample = {
  document: {
    fileName: 'umowa.pdf',
    pages: 4,
    language: 'pl',
    type: 'umowa',
    title: 'Umowa serwisowa',
    date: '2026-09-01',
  },
  summary:
    'Umowa określa zasady świadczenia usług serwisowych. Zawarto ją na 12 miesięcy. Wynagrodzenie wynosi 12 500 zł.',
  keyPoints: ['Okres umowy 12 mies.', 'Wynagrodzenie 12 500 PLN', 'Termin płatności 14 dni'],
  entities: { organizations: ['Przykład sp. z o.o.'], people: [] },
  amounts: [{ value: 12500.0, currency: 'PLN', context: 'wynagrodzenie' }],
  dates: [{ date: '2026-10-01', context: 'termin płatności' }],
  keywords: ['serwis', 'SLA'],
};

const clone = <T>(v: T): T => structuredClone(v);

describe('AnalysisResultSchema', () => {
  it('accepts the example from the brief', () => {
    expect(AnalysisResultSchema.safeParse(briefExample).success).toBe(true);
  });

  it('accepts null title/date and empty lists (missing information)', () => {
    const data = clone(briefExample);
    Object.assign(data.document, { title: null, date: null });
    Object.assign(data, { amounts: [], dates: [], keywords: [] });
    data.entities.organizations = [];
    expect(AnalysisResultSchema.safeParse(data).success).toBe(true);
  });

  it('allows extra fields such as meta (fields may be added)', () => {
    const data = {
      ...clone(briefExample),
      meta: { model: 'gemini', chunks: 1, analyzedAt: '2026-11-30T10:00:00Z' },
    };
    expect(AnalysisResultSchema.safeParse(data).success).toBe(true);
  });

  it.each([
    ['document', (d: typeof briefExample) => delete (d as Partial<typeof d>).document],
    ['summary', (d: typeof briefExample) => delete (d as Partial<typeof d>).summary],
    ['keyPoints', (d: typeof briefExample) => delete (d as Partial<typeof d>).keyPoints],
    ['entities', (d: typeof briefExample) => delete (d as Partial<typeof d>).entities],
    ['amounts', (d: typeof briefExample) => delete (d as Partial<typeof d>).amounts],
    ['dates', (d: typeof briefExample) => delete (d as Partial<typeof d>).dates],
    ['keywords', (d: typeof briefExample) => delete (d as Partial<typeof d>).keywords],
  ])('rejects a result without required field "%s"', (_name, remove) => {
    const data = clone(briefExample);
    remove(data);
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });

  it('rejects an unknown document type', () => {
    const data = clone(briefExample);
    (data.document as { type: string }).type = 'list';
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });

  it.each(['01.09.2026', '2026-9-1', '2026-02-30', '2026-13-01', ''])(
    'rejects non-ISO or impossible date "%s"',
    (date) => {
      const data = clone(briefExample);
      data.document.date = date;
      expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
    },
  );

  it.each(['zł', 'pln', 'PL', 'EURO'])('rejects non-ISO 4217 currency "%s"', (currency) => {
    const data = clone(briefExample);
    data.amounts[0].currency = currency;
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });

  it.each(['pol', 'PL', 'polski'])('rejects non-ISO 639-1 language "%s"', (language) => {
    const data = clone(briefExample);
    data.document.language = language;
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });

  it('rejects amount value given as a string', () => {
    const data = clone(briefExample);
    (data.amounts[0] as { value: unknown }).value = '12 500,00';
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });

  it('enforces 3–7 key points', () => {
    const tooFew = clone(briefExample);
    tooFew.keyPoints = ['a', 'b'];
    const tooMany = clone(briefExample);
    tooMany.keyPoints = ['1', '2', '3', '4', '5', '6', '7', '8'];
    expect(AnalysisResultSchema.safeParse(tooFew).success).toBe(false);
    expect(AnalysisResultSchema.safeParse(tooMany).success).toBe(false);
  });

  it('rejects non-positive page count', () => {
    const data = clone(briefExample);
    data.document.pages = 0;
    expect(AnalysisResultSchema.safeParse(data).success).toBe(false);
  });
});

describe('buildResult', () => {
  it('combines file facts with model output into a schema-valid result', () => {
    const ai: AiOutput = {
      language: 'pl',
      type: 'umowa',
      title: 'Umowa serwisowa',
      date: '2026-09-01',
      summary: briefExample.summary,
      keyPoints: briefExample.keyPoints,
      entities: briefExample.entities,
      amounts: briefExample.amounts,
      dates: briefExample.dates,
      keywords: briefExample.keywords,
    };
    expect(AiOutputSchema.safeParse(ai).success).toBe(true);
    const result = buildResult({ fileName: 'umowa.pdf', pages: 4 }, ai);
    expect(result).toEqual(briefExample);
  });
});

describe('AnalyzeRequestSchema', () => {
  it('rejects empty text', () => {
    expect(
      AnalyzeRequestSchema.safeParse({ fileName: 'a.pdf', pages: 1, text: '   ' }).success,
    ).toBe(false);
  });
});

describe('countSentences', () => {
  it('counts simple sentences', () => {
    expect(countSentences('Ala ma kota. Kot ma Alę! Czy to prawda?')).toBe(3);
  });

  it('does not split on decimal numbers', () => {
    expect(countSentences('Kwota wynosi 12.500,00 zł. Termin to 14 dni.')).toBe(2);
  });
});

describe('date categories', () => {
  it('accepts an optional category and splits key vs reference dates', () => {
    const data = structuredClone(briefExample);
    const dates = [
      { date: '2026-10-01', context: 'termin płatności', category: 'key' as const },
      { date: '2011-02-25', context: 'data ustawy', category: 'reference' as const },
      { date: '2026-03-12', context: 'bez kategorii (stara historia)' },
    ];
    expect(AnalysisResultSchema.safeParse({ ...data, dates }).success).toBe(true);
    const { key, reference } = splitDates(dates);
    expect(key.map((d) => d.date)).toEqual(['2026-10-01', '2026-03-12']);
    expect(reference.map((d) => d.date)).toEqual(['2011-02-25']);
  });

  it('rejects an unknown category', () => {
    const data = structuredClone(briefExample);
    const dates = [{ date: '2026-10-01', context: 'x', category: 'other' }];
    expect(AnalysisResultSchema.safeParse({ ...data, dates }).success).toBe(false);
  });
});
