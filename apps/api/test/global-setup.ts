import { execSync } from 'node:child_process';

/**
 * Applies migrations to the test database (non-destructive). Tests never wipe data;
 * every test run uses its own unique names, so runs do not interfere with each other.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://bn:bn@localhost:5432/baltic_nexus_test';
  if (!/_test\b/.test(url)) throw new Error('TEST_DATABASE_URL must point to a *_test database');
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } });
}
