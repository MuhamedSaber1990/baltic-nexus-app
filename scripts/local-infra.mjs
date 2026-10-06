// Runs PostgreSQL and Valkey without Docker, for development and tests.
// PostgreSQL comes from the embedded-postgres npm package; Valkey from a prebuilt
// binary (set VALKEY_BIN, default ~/.local/opt/valkey-9.0.0-noble-x86_64/bin/valkey-server).
// Usage: pnpm local:infra   (Ctrl+C to stop)
import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '.local-infra');
mkdirSync(root, { recursive: true });
const dataDir = path.join(root, 'pg');
const fresh = !existsSync(path.join(dataDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'bn', password: 'bn', port: 5432, persistent: true });
if (fresh) await pg.initialise();
await pg.start();
try { await pg.createDatabase('baltic_nexus'); } catch { /* already exists */ }
try { await pg.createDatabase('baltic_nexus_test'); } catch { /* already exists */ }
console.log('PostgreSQL ready on 5432 (bn/bn)');

const valkeyBin = process.env.VALKEY_BIN ?? path.join(homedir(), '.local/opt/valkey-9.0.0-noble-x86_64/bin/valkey-server');
const valkey = spawn(valkeyBin, ['--port', '6379', '--save', '', '--appendonly', 'no'], { stdio: 'inherit' });
console.log('Valkey starting on 6379');

const stop = async () => { valkey.kill(); await pg.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
