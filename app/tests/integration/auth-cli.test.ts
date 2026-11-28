import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { Hash } from '@adonisjs/hash';
import { Scrypt } from '@adonisjs/hash/drivers/scrypt';
import { openDatabase } from '../../server/db/connection';
import { migrateDatabase } from '../../server/db/migrate';
import { seedAdministrator } from '../../server/db/seed';
import { authCredentials } from '../../server/db/schema';
it('initializes the existing administrator once through the real CLI without printing secrets', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mediquest-auth-cli-'));
  const path = join(directory, 'test.sqlite');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const c = openDatabase({ MEDIQUEST_DB_PATH: path });
  try {
    migrateDatabase(c, join(root, 'drizzle'));
    seedAdministrator(c);
    const password = 'PRIVATE_TEST_ONLY_PASSWORD';
    const run = () =>
      spawnSync(process.execPath, ['scripts/auth-initialize.ts'], {
        cwd: root,
        env: { ...process.env, MEDIQUEST_DB_PATH: path },
        input: JSON.stringify({ loginId: 'Admin', password }),
        encoding: 'utf8',
        timeout: 10000,
      });
    const first = run();
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout + first.stderr).not.toContain(password);
    const credential = c.db.select().from(authCredentials).get()!;
    expect(credential.userId).toBe(1);
    expect(credential.loginId).toBe('admin');
    expect(
      await new Hash(new Scrypt({})).verify(credential.passwordHash, password),
    ).toBe(true);
    const second = run();
    expect(second.status).toBe(1);
    expect(second.stdout + second.stderr).not.toContain(password);
    expect(c.db.select().from(authCredentials).get()).toEqual(credential);
  } finally {
    c.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
