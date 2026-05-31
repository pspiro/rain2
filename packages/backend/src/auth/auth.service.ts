import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

@Injectable()
export class AuthService {
  /** Generate a random 32-byte base64url API key (shown to the user once). */
  generateApiKey(): string {
    return randomBytes(32).toString('base64url');
  }

  /** sha256(key) as lowercase hex — only this is ever persisted. */
  hashApiKey(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex');
  }
}
