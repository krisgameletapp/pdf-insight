import { describe, expect, it } from 'vitest';
import {
  collapseDigitSeparators,
  groundAmounts,
  groundDates,
  isAmountInText,
  isDateInText,
  normalizeForDates,
} from './grounding';

const source = `Wynagrodzenie 184 500,00 zł netto, VAT 42 435,00 zł.
Licencje 2 150 EUR rocznie. Dojazd 1,15 zł/km. Zwrot przy wzroście o 4,2 mln zł.
Faktura: 12.730,50 PLN. Kara 0,2% dziennie.`;
const collapsed = collapseDigitSeparators(source);

describe('collapseDigitSeparators', () => {
  it('joins digits split by spaces, dots and commas', () => {
    expect(collapseDigitSeparators('184 500,00 i 12.730,50')).toBe('18450000 i 1273050');
  });
});

describe('isAmountInText', () => {
  it.each([184500, 42435, 2150, 1.15, 4_200_000, 12730.5])('finds %s', (value) => {
    expect(isAmountInText(value, collapsed)).toBe(true);
  });

  it.each([1, 999, 184501, 2_000_000])('does not find invented %s', (value) => {
    expect(isAmountInText(value, collapsed)).toBe(false);
  });
});

describe('groundAmounts', () => {
  it('drops amounts that do not appear in the text', () => {
    const { kept, dropped } = groundAmounts(
      [
        { value: 184500, currency: 'PLN', context: 'wynagrodzenie' },
        { value: 777777, currency: 'PLN', context: 'zmyślone' },
      ],
      source,
    );
    expect(kept.map((a) => a.value)).toEqual([184500]);
    expect(dropped).toBe(1);
  });
});

describe('isDateInText / groundDates', () => {
  const text = normalizeForDates(`zawarta w dniu 12.03.2026 r. Ustawa z dnia 25 lutego 2011 r.
  Go-live: 12 października 2026 r. Termin 1.04.2027. ISO 2026-11-20. Dostępność: wrzesień 2025, 99,82%.
  Executive summary signed March 5, 2026.`);

  it.each(['2026-03-12', '2011-02-25', '2026-10-12', '2027-04-01', '2026-11-20', '2026-03-05'])(
    'finds %s written in some format',
    (iso) => {
      expect(isDateInText(iso, text)).toBe(true);
    },
  );

  it('rejects a day invented from a month-only mention', () => {
    expect(isDateInText('2025-09-01', text)).toBe(false);
  });

  it('does not match a different day sharing digits', () => {
    expect(isDateInText('2026-03-02', text)).toBe(false);
    expect(isDateInText('2026-02-12', text)).toBe(false);
  });

  it('drops only ungrounded dates', () => {
    const { kept, dropped } = groundDates(
      [
        { date: '2026-03-12', context: 'zawarcie' },
        { date: '2025-09-01', context: 'wrzesień 2025 (zmyślony dzień)' },
      ],
      'zawarta 12.03.2026, dane za wrzesień 2025',
    );
    expect(kept.map((d) => d.date)).toEqual(['2026-03-12']);
    expect(dropped).toBe(1);
  });
});
