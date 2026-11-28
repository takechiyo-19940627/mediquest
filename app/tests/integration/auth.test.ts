import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDatabase } from '../../server/db/connection';
import { migrateDatabase } from '../../server/db/migrate';
import { seedAdministrator } from '../../server/db/seed';
import { authCredentials, authSessions, users } from '../../server/db/schema';
import {
  initializeAdministrator,
  login,
  resolveSession,
  revokeSession,
  revokeAllSessions,
  reserveLoginAttempt,
  digest,
} from '../../server/auth/service';
const migrations = fileURLToPath(new URL('../../drizzle', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'mediquest-auth-'));
let counter = 0;
const connections: ReturnType<typeof openDatabase>[] = [];
function fresh() {
  const connection = openDatabase({
    MEDIQUEST_DB_PATH: join(directory, `${counter++}.sqlite`),
  });
  connections.push(connection);
  migrateDatabase(connection, migrations);
  seedAdministrator(connection);
  initializeAdministrator(connection, 'Admin', 'test-hash');
  return connection;
}
afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));
const input = { loginId: ' ADMIN ', password: 'a long test password' };
const verify = async (hash: string) => hash === 'test-hash';
describe('database authentication lifecycle', () => {
  it('keeps internal identity, stores only token hashes and uses current role', async () => {
    const c = fresh();
    const result = await login(c, input, 'local', verify, 'dummy');
    expect(resolveSession(c, result.token)).toEqual({
      id: 1,
      role: 'admin',
      loginId: 'admin',
    });
    expect(c.db.select().from(authSessions).get()?.tokenHash).toBe(
      digest(result.token),
    );
    c.db.update(users).set({ role: 'learner' }).where(eq(users.id, 1)).run();
    expect(resolveSession(c, result.token)?.role).toBe('learner');
    expect(resolveSession(c, result.token, result.expiresAt)).toBeNull();
    expect(resolveSession(c, 'forged')).toBeNull();
    migrateDatabase(c, migrations);
    expect(c.db.select().from(authCredentials).get()?.userId).toBe(1);
  });
  it('revokes one session or all sessions and rejects disabled users', async () => {
    const c = fresh();
    const a = await login(c, input, 'local', verify, 'dummy');
    const b = await login(c, input, 'local', verify, 'dummy');
    revokeSession(c, a.token);
    expect(resolveSession(c, a.token)).toBeNull();
    expect(resolveSession(c, b.token)).not.toBeNull();
    revokeAllSessions(c, 1);
    expect(resolveSession(c, b.token)).toBeNull();
    const d = await login(c, input, 'local', verify, 'dummy');
    c.db.update(authCredentials).set({ disabledAt: Date.now() }).run();
    expect(resolveSession(c, d.token)).toBeNull();
    await expect(
      login(c, input, 'local', verify, 'dummy'),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('rechecks credentials after asynchronous verification without holding a transaction', async () => {
    const c = fresh();
    await expect(
      login(
        c,
        input,
        'local',
        async () => {
          expect(c.client.inTransaction).toBe(false);
          c.db.update(authCredentials).set({ passwordHash: 'changed' }).run();
          return true;
        },
        'dummy',
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(c.db.select().from(authSessions).all()).toEqual([]);
  });
  it('does not overwrite initialized credentials or promote another user', () => {
    const c = fresh();
    expect(() => initializeAdministrator(c, 'new-id', 'new-hash')).toThrow();
    c.db.delete(authCredentials).run();
    c.db.update(users).set({ role: 'learner' }).run();
    expect(() => initializeAdministrator(c, 'new-id', 'new-hash')).toThrow();
  });
  it('reserves attempts atomically, including nonexistent IDs, and releases expired windows', async () => {
    const c = fresh();
    for (let n = 0; n < 5; n++)
      await expect(
        login(
          c,
          { ...input, loginId: 'missing' },
          'local',
          async (hash) => {
            expect(hash).toBe('dummy');
            return false;
          },
          'dummy',
        ),
      ).rejects.toMatchObject({ status: 401 });
    await expect(
      login(c, { ...input, loginId: 'missing' }, 'local', verify, 'dummy'),
    ).rejects.toMatchObject({ status: 429 });
    expect(() =>
      reserveLoginAttempt(c, 'missing', 'local', Date.now() + 16 * 60 * 1000),
    ).not.toThrow();
  });
});
