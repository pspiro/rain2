import { toCents, fromCents, roundMoney, sumMoney, computeSubtotalCents, computeTotalCents } from '@rain2/shared';

describe('money helpers', () => {
  it('rounds half-up to cents', () => {
    expect(toCents(1.005)).toBe(101);
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.675)).toBe(2.68);
  });

  it('sums without float drift', () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([100.1, 200.2, 0.05])).toBe(300.35);
  });

  it('round-trips cents', () => {
    expect(fromCents(toCents(123.45))).toBe(123.45);
  });

  it('computes subtotal Σ(hours × rate) in cents', () => {
    const cents = computeSubtotalCents([
      { hours: 6.5, rate: 150 },
      { hours: 2, rate: 100 },
    ]);
    expect(cents).toBe(97500 + 20000);
  });

  it('applies tax to subtotal, half-up', () => {
    const subtotal = computeSubtotalCents([{ hours: 10, rate: 100 }]); // 100000
    expect(computeTotalCents(subtotal, 0.0825)).toBe(108250);
  });
});
