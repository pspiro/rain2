/**
 * Decimal-safe money helpers.
 *
 * The wire format is a JSON number with two decimal places (see openapi `Money`
 * and concerns.md C12). To avoid IEEE-754 drift when summing dollar amounts, all
 * arithmetic here is done in integer cents and only converted back to a dollar
 * number at the edge.
 */

/** Convert a dollar amount to integer cents, rounding half-up. */
export function toCents(dollars: number): number {
  // Scale and round half-up (away from zero handled via sign).
  const scaled = dollars * 100;
  return scaled >= 0 ? Math.round(scaled + 1e-9) : -Math.round(-scaled + 1e-9);
}

/** Convert integer cents back to a dollar number with 2 decimals. */
export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/** Round a dollar amount to cents, half-up. */
export function roundMoney(dollars: number): number {
  return fromCents(toCents(dollars));
}

/**
 * Invoice subtotal = Σ(hours × rate). Computed in cents per line, then summed,
 * to keep the running total decimal-safe.
 */
export function computeSubtotalCents(
  lineItems: ReadonlyArray<{ hours: number; rate: number }>,
): number {
  return lineItems.reduce((sum, li) => sum + toCents(li.hours * li.rate), 0);
}

/**
 * Invoice total = round_half_up(subtotal × (1 + taxRate), 2).
 * Returns integer cents.
 */
export function computeTotalCents(subtotalCents: number, taxRate: number): number {
  return toCents(fromCents(subtotalCents) * (1 + taxRate));
}

/** Sum a list of dollar amounts decimal-safely, returning a dollar number. */
export function sumMoney(amounts: ReadonlyArray<number>): number {
  return fromCents(amounts.reduce((sum, a) => sum + toCents(a), 0));
}
