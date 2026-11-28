import { describe, expect, it } from 'vitest';
import {
  normalizeLoginId,
  validatePassword,
} from '../../server/auth/validation';
describe('authentication inputs', () => {
  it('normalizes IDs without requiring personal information', () => {
    expect(normalizeLoginId(' A_b.C-9 ')).toBe('a_b.c-9');
    for (const value of ['ab', 'a@b.c', '管理者', 'a'.repeat(65), null])
      expect(() => normalizeLoginId(value)).toThrow();
  });
  it('preserves password spaces and supports long Unicode passwords', () => {
    const password = ' 長いパスワードの入力をそのまま残します ';
    expect(validatePassword(password)).toBe(password);
    for (const value of ['a'.repeat(14), 'a'.repeat(129), null])
      expect(() => validatePassword(value)).toThrow();
  });
});
