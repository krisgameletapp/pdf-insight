import { describe, expect, it } from 'vitest';
import { collapseDigitSeparators, groundAmounts, isAmountInText } from './grounding';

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
