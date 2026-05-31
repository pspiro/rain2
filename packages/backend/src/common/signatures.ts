import { createHmac, timingSafeEqual } from 'node:crypto';

/** Constant-time hex compare that won't throw on length mismatch. */
function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Verify a Stripe-Signature header. Stripe's scheme:
 *   header = "t=<unix>,v1=<hex>"  where  hex = HMAC_SHA256(secret, `${t}.${payload}`)
 * Pure + deterministic, so it's unit-tested directly.
 */
export function verifyStripeSignature(
  payload: string,
  header: string | undefined,
  secret: string,
): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const [k, v] = kv.split('=');
      return [k?.trim(), v?.trim()] as const;
    }),
  );
  const t = parts['t'];
  const v1 = parts['v1'];
  if (!t || !v1) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return safeEqualHex(expected, v1);
}

/** Build a valid Stripe-Signature header (used by tests + dev tooling). */
export function buildStripeSignature(payload: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

/**
 * Verify a Coinbase Commerce X-CC-Webhook-Signature header:
 *   signature = HMAC_SHA256(sharedSecret, rawBody)  (hex)
 */
export function verifyCoinbaseSignature(
  payload: string,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(payload).digest('hex');
  return safeEqualHex(expected, signature);
}

/** Build a valid Coinbase signature (used by tests + dev tooling). */
export function buildCoinbaseSignature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}
