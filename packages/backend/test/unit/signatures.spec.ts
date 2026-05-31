import {
  verifyStripeSignature,
  buildStripeSignature,
  verifyCoinbaseSignature,
  buildCoinbaseSignature,
} from '../../src/common/signatures';

describe('signature verification', () => {
  const payload = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });

  describe('stripe', () => {
    const secret = 'whsec_abc';
    it('accepts a valid signature', () => {
      const header = buildStripeSignature(payload, secret, 1700000000);
      expect(verifyStripeSignature(payload, header, secret)).toBe(true);
    });
    it('rejects a tampered payload', () => {
      const header = buildStripeSignature(payload, secret, 1700000000);
      expect(verifyStripeSignature(payload + 'x', header, secret)).toBe(false);
    });
    it('rejects the wrong secret', () => {
      const header = buildStripeSignature(payload, secret);
      expect(verifyStripeSignature(payload, header, 'other')).toBe(false);
    });
    it('rejects a missing header', () => {
      expect(verifyStripeSignature(payload, undefined, secret)).toBe(false);
    });
  });

  describe('coinbase', () => {
    const secret = 'cb_secret';
    it('accepts a valid signature', () => {
      const sig = buildCoinbaseSignature(payload, secret);
      expect(verifyCoinbaseSignature(payload, sig, secret)).toBe(true);
    });
    it('rejects a bad signature', () => {
      expect(verifyCoinbaseSignature(payload, 'deadbeef', secret)).toBe(false);
    });
  });
});
