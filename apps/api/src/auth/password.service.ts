import { createHash, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

/**
 * Password hashing. New hashes use argon2id; legacy SHA1 hex hashes
 * (from the ported system) are still verified so existing users can log in
 * and are upgraded to argon2 on next password change.
 */
@Injectable()
export class PasswordService {
  async hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    if (!hash || !plain) {
      return false;
    }
    if (hash.startsWith('$argon2')) {
      try {
        return await argon2.verify(hash, plain);
      } catch {
        return false;
      }
    }
    // legacy SHA1 (uppercase hex)
    const legacy = createHash('sha1').update(plain, 'utf8').digest('hex').toUpperCase();
    const a = Buffer.from(legacy);
    const b = Buffer.from(hash.toUpperCase());
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

export const PASSWORD_POLICY = {
  minLength: 8,
  /** how many previous passwords may not be reused */
  historySize: 5,
  /** days before a password must be changed (0 = never expires) */
  maxAgeDays: 90,
} as const;

/** Returns an error message, or null when the password satisfies policy. */
export function validatePasswordPolicy(plain: string): string | null {
  if (!plain || plain.length < PASSWORD_POLICY.minLength) {
    return `Password must be at least ${PASSWORD_POLICY.minLength} characters`;
  }
  if (!/[a-z]/.test(plain) || !/[A-Z]/.test(plain) || !/\d/.test(plain)) {
    return 'Password must contain upper case, lower case and a digit';
  }
  return null;
}
