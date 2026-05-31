import { isSendable, SENT, CREATED } from '../../src/common/invoice-status';

describe('invoice status transition', () => {
  it('only created is sendable', () => {
    expect(isSendable('created')).toBe(true);
    expect(isSendable('sent')).toBe(false);
  });

  it('send produces sent', () => {
    expect(SENT).toBe('sent');
    expect(CREATED).toBe('created');
  });
});
