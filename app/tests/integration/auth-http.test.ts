import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { fetch } from '@nuxt/test-utils/e2e';
import { Hash } from '@adonisjs/hash';
import { Scrypt } from '@adonisjs/hash/drivers/scrypt';
import { eq } from 'drizzle-orm';
import { setupSharedHttpServer } from '../fixtures/http-server';
import { openDatabase } from '../../server/db/connection';
import { migrateDatabase } from '../../server/db/migrate';
import { seedAdministrator } from '../../server/db/seed';
import { initializeAdministrator } from '../../server/auth/service';
import { authCredentials, authSessions } from '../../server/db/schema';
const directory = mkdtempSync(join(tmpdir(), 'mediquest-auth-http-'));
const database = join(directory, 'db.sqlite');
const connection = openDatabase({ MEDIQUEST_DB_PATH: database });
migrateDatabase(
  connection,
  fileURLToPath(new URL('../../drizzle', import.meta.url)),
);
seedAdministrator(connection);
const password = 'only a test password 123';
initializeAdministrator(
  connection,
  'admin',
  await new Hash(new Scrypt({})).make(password),
);
const origin = 'http://127.0.0.1:3290';
const post = (
  path: string,
  body: unknown,
  cookie = '',
  requestOrigin = origin,
) =>
  fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: requestOrigin,
      cookie,
    },
    body: JSON.stringify(body),
  });
const signIn = () => post('/api/auth/login', { loginId: 'admin', password });
describe('authentication over real HTTP', async () => {
  await setupSharedHttpServer({
    rootDir: fileURLToPath(new URL('../..', import.meta.url)),
    port: 3290,
    env: {
      MEDIQUEST_DB_PATH: database,
      MEDIQUEST_LOCAL_MODE: 'true',
      MEDIQUEST_LOCAL_ORIGIN: origin,
      NUXT_APP_SECRET: 'test-only-auth-secret-at-least-thirty-two-characters',
    },
  });
  afterAll(() => {
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  });
  it('rejects anonymous access, CSRF, malformed input and forged cookies', async () => {
    expect((await fetch('/api/auth/me')).status).toBe(401);
    expect(
      (
        await fetch('/api/auth/login', {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: '{',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(
          '/api/auth/login',
          { loginId: 'admin', password },
          '',
          'https://attacker.invalid',
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(403);
    expect((await post('/api/auth/login', null)).status).toBe(400);
    expect(
      (
        await fetch('/api/auth/me', {
          headers: { cookie: 'mediquest-session=forged' },
        })
      ).status,
    ).toBe(401);
  });
  it('seals a private token, checks DB on both session APIs and revokes a copied cookie', async () => {
    const result = await signIn();
    expect(result.status).toBe(200);
    const header = result.headers.get('set-cookie') ?? '';
    expect(header).toContain('HttpOnly');
    expect(header.toLowerCase()).toContain('samesite=strict');
    const cookie = header.split(';')[0]!;
    const body = await result.json();
    expect(body).toEqual({ user: { id: 1, role: 'admin', loginId: 'admin' } });
    expect((await fetch('/api/auth/me', { headers: { cookie } })).status).toBe(
      200,
    );
    const session = await fetch('/api/_auth/session', { headers: { cookie } });
    expect(session.status).toBe(200);
    expect(await session.json()).not.toHaveProperty('secure');
    expect(
      (await fetch('/api/admin/sources', { headers: { cookie } })).status,
    ).toBe(403);
    expect((await post('/api/auth/logout', {}, cookie)).status).toBe(200);
    expect((await fetch('/api/auth/me', { headers: { cookie } })).status).toBe(
      401,
    );
    expect(
      (await fetch('/api/_auth/session', { headers: { cookie } })).status,
    ).toBe(401);
  });
  it('enforces CSRF and database revocation for library DELETE and rejects stopped sessions', async () => {
    const first = await signIn();
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!;
    expect(
      (
        await fetch('/api/_auth/session', {
          method: 'DELETE',
          headers: { cookie },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch('/api/_auth/session', {
          method: 'DELETE',
          headers: { cookie, origin, 'content-type': 'application/json' },
        })
      ).status,
    ).toBe(200);
    expect((await fetch('/api/auth/me', { headers: { cookie } })).status).toBe(
      401,
    );
    const next = await signIn();
    const stoppedCookie = next.headers.get('set-cookie')!.split(';')[0]!;
    connection.db
      .update(authCredentials)
      .set({ disabledAt: Date.now() })
      .where(eq(authCredentials.userId, 1))
      .run();
    expect(
      (await fetch('/api/auth/me', { headers: { cookie: stoppedCookie } }))
        .status,
    ).toBe(401);
    expect(
      (
        await fetch('/api/_auth/session', {
          headers: { cookie: stoppedCookie },
        })
      ).status,
    ).toBe(401);
    expect((await signIn()).status).toBe(401);
    expect(connection.db.select().from(authSessions).all().length).toBe(3);
  });
});
