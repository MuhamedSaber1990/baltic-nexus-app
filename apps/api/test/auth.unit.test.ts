import { describe, expect, it } from 'vitest';
import { microsoftEmailVerified } from '../src/auth/oauth.service.js';

const token = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

describe('Microsoft email verification', () => {
  it('trusts personal Microsoft accounts', () => {
    expect(microsoftEmailVerified(token({ tid: '9188040d-6c67-4c5b-b112-36a304b66dad', email: 'a@outlook.com' }))).toBe(true);
  });

  it('trusts a work account only when Microsoft says the tenant owns the email domain', () => {
    expect(microsoftEmailVerified(token({ tid: 'a-company-tenant', email: 'a@company.lt', xms_edov: true }))).toBe(true);
    expect(microsoftEmailVerified(token({ tid: 'a-company-tenant', email: 'a@company.lt', xms_edov: '1' }))).toBe(true);
  });

  it('does not trust an email set by any other tenant (the nOAuth attack)', () => {
    expect(microsoftEmailVerified(token({ tid: 'attacker-tenant', email: 'owner@gmail.com' }))).toBe(false);
    expect(microsoftEmailVerified(token({ tid: 'attacker-tenant', email: 'owner@gmail.com', xms_edov: false }))).toBe(false);
  });

  it('treats a missing or broken ID token as unverified', () => {
    expect(microsoftEmailVerified(undefined)).toBe(false);
    expect(microsoftEmailVerified('not-a-token')).toBe(false);
    expect(microsoftEmailVerified('a.%%%.c')).toBe(false);
  });
});
