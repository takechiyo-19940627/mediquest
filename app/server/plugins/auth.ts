import { createError } from 'h3';
import { resolveSession, revokeSession } from '../auth/service';
import { getSharedDatabase } from '../db/shared';
export default defineNitroPlugin(() => {
  sessionHooks.hook('fetch', (session) => {
    const user = resolveSession(getSharedDatabase(), session.secure?.token);
    if (!user)
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    session.user = user;
  });
  sessionHooks.hook('clear', (session) => {
    revokeSession(getSharedDatabase(), session.secure?.token);
  });
});
