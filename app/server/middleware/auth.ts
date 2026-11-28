import { createError, getCookie } from 'h3';
import { guardAuthRequest } from '../auth/http';
import { resolveSession } from '../auth/service';
import { getSharedDatabase } from '../db/shared';
export default defineEventHandler(async (event) => {
  if (!event.path.startsWith('/api/')) return;
  const authRoute =
    event.path.split('?')[0]?.startsWith('/api/auth/') ||
    event.path.split('?')[0] === '/api/_auth/session';
  if (authRoute) guardAuthRequest(event);
  const cookieName = useRuntimeConfig(event).session.name;
  if (!getCookie(event, cookieName)) return;
  // Until #101, never let an authenticated user fall through to fixed user 1.
  if (!authRoute && event.path.split('?')[0] !== '/api/health')
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' });
  const session = await getUserSession(event);
  event.context.authUser = resolveSession(
    getSharedDatabase(),
    session.secure?.token,
  );
});
