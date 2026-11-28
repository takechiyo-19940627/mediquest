import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { Connection } from '../db/connection.ts';
import {
  authAttempts,
  authCredentials,
  authSessions,
  users,
} from '../db/schema.ts';
import { AuthError, normalizeLoginId, validatePassword } from './validation.ts';

export const sessionLifetime = 8 * 60 * 60 * 1000;
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function initializeAdministrator(
  connection: Connection,
  login: unknown,
  passwordHash: string,
) {
  const loginId = normalizeLoginId(login);
  return connection.db.transaction(
    (tx) => {
      const user = tx.select().from(users).where(eq(users.id, 1)).get();
      if (
        user?.role !== 'admin' ||
        tx
          .select()
          .from(authCredentials)
          .where(eq(authCredentials.userId, 1))
          .get()
      )
        throw new AuthError(409);
      tx.insert(authCredentials)
        .values({ userId: 1, loginId, passwordHash })
        .run();
    },
    { behavior: 'immediate' },
  );
}
export function reserveLoginAttempt(
  connection: Connection,
  loginId: string,
  address: string,
  now = Date.now(),
) {
  const allowed = connection.db.transaction(
    (tx) => {
      tx.delete(authAttempts).where(lt(authAttempts.expiresAt, now)).run();
      const limits: [string, number][] = [
        [`id:${digest(loginId)}`, 5],
        [`ip:${digest(address)}`, 30],
        ['global', 100],
      ];
      const rows = limits.map(([key, limit]) => ({
        key,
        limit,
        row: tx
          .select()
          .from(authAttempts)
          .where(eq(authAttempts.key, key))
          .get(),
      }));
      if (
        rows.some(
          ({ row, limit }) => row && row.expiresAt > now && row.count >= limit,
        )
      )
        return false;
      for (const { key, row } of rows) {
        const current = row && row.expiresAt > now;
        const values = {
          count: current ? row.count + 1 : 1,
          expiresAt: current ? row.expiresAt : now + 15 * 60 * 1000,
        };
        tx.insert(authAttempts)
          .values({ key, ...values })
          .onConflictDoUpdate({ target: authAttempts.key, set: values })
          .run();
      }
      return true;
    },
    { behavior: 'immediate' },
  );
  if (!allowed) throw new AuthError(429);
}
export async function login(
  connection: Connection,
  input: { loginId?: unknown; password?: unknown },
  address: string,
  verify: (hash: string, password: string) => Promise<boolean>,
  dummyHash: string,
) {
  const loginId = normalizeLoginId(input.loginId);
  const password = validatePassword(input.password);
  reserveLoginAttempt(connection, loginId, address);
  const credential = connection.db
    .select()
    .from(authCredentials)
    .where(eq(authCredentials.loginId, loginId))
    .get();
  const valid = await verify(credential?.passwordHash ?? dummyHash, password);
  if (!valid || !credential) throw new AuthError();
  return connection.db.transaction(
    (tx) => {
      const current = tx
        .select()
        .from(authCredentials)
        .where(eq(authCredentials.userId, credential.userId))
        .get();
      if (
        !current ||
        current.disabledAt !== null ||
        current.passwordHash !== credential.passwordHash
      )
        throw new AuthError();
      const now = Date.now();
      const token = randomBytes(32).toString('hex');
      tx.insert(authSessions)
        .values({
          tokenHash: digest(token),
          userId: credential.userId,
          createdAt: now,
          expiresAt: now + sessionLifetime,
        })
        .run();
      return { token, expiresAt: now + sessionLifetime };
    },
    { behavior: 'immediate' },
  );
}
export function resolveSession(
  connection: Connection,
  token: unknown,
  now = Date.now(),
) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  return (
    connection.db
      .select({
        id: users.id,
        role: users.role,
        loginId: authCredentials.loginId,
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .innerJoin(authCredentials, eq(authCredentials.userId, users.id))
      .where(
        and(
          eq(authSessions.tokenHash, digest(token)),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, now),
          isNull(authCredentials.disabledAt),
        ),
      )
      .get() ?? null
  );
}
export function revokeSession(connection: Connection, token: unknown) {
  if (typeof token === 'string')
    connection.db
      .update(authSessions)
      .set({ revokedAt: Date.now() })
      .where(eq(authSessions.tokenHash, digest(token)))
      .run();
}
export function revokeAllSessions(
  connection: Pick<Connection, 'db'>,
  userId: number,
) {
  connection.db
    .update(authSessions)
    .set({ revokedAt: Date.now() })
    .where(eq(authSessions.userId, userId))
    .run();
}
