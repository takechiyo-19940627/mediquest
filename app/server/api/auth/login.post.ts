import { randomBytes } from 'node:crypto';
import { limitedSourceJson } from '../../utils/source-http';
import { login, resolveSession, revokeSession } from '../../auth/service';
import { AuthError } from '../../auth/validation';
import { safeAuthError } from '../../auth/http';
import { getSharedDatabase } from '../../db/shared';
let active = 0;
let dummyHash: Promise<string> | undefined;
export default defineEventHandler(async (event) => {
  if (active >= 2) return safeAuthError(new AuthError(429));
  active++;
  try {
    const body = await limitedSourceJson(event);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new AuthError(400);
    dummyHash ??= hashPassword(randomBytes(32).toString('hex'));
    const connection = getSharedDatabase();
    const result = await login(
      connection,
      body,
      event.node.req.socket.remoteAddress ?? '',
      verifyPassword,
      await dummyHash,
    );
    try {
      const old = await getUserSession(event);
      revokeSession(connection, old.secure?.token);
      const user = resolveSession(connection, result.token);
      if (!user) throw new AuthError();
      await replaceUserSession(event, {
        user,
        secure: { token: result.token },
      });
      return { user };
    } catch (error) {
      revokeSession(connection, result.token);
      throw error;
    }
  } catch (error) {
    return safeAuthError(error);
  } finally {
    active--;
  }
});
