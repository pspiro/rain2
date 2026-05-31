import { invoiceTotals } from '../../src/common/totals';

describe('invoiceTotals', () => {
  it('computes subtotal and taxed total', () => {
    const { subtotal, total } = invoiceTotals(
      [
        { date: '2026-04-10', description: 'a', hours: 20, rate: 150 },
        { date: '2026-04-12', description: 'b', hours: 12, rate: 150 },
      ],
      0.0825,
    );
    expect(subtotal).toBe(4800);
    expect(total).toBe(5196); // 4800 * 1.0825
  });

  it('defaults tax to 0', () => {
    const { total } = invoiceTotals([{ date: '2026-01-01', description: 'x', hours: 1, rate: 99.99 }], 0);
    expect(total).toBe(99.99);
  });
});
