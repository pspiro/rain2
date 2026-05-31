import { AuthService } from '../../src/auth/auth.service';

describe('AuthService', () => {
  const auth = new AuthService();

  it('hashes deterministically', () => {
    expect(auth.hashApiKey('abc')).toBe(auth.hashApiKey('abc'));
  });

  it('different keys hash differently', () => {
    expect(auth.hashApiKey('abc')).not.toBe(auth.hashApiKey('abd'));
  });

  it('generates unique, non-trivial keys', () => {
    const a = auth.generateApiKey();
    const b = auth.generateApiKey();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
  });
});
