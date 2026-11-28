import { createError } from 'h3';
import type { resolveSession } from '../../auth/service';
export default defineEventHandler(
  (event): { user: NonNullable<ReturnType<typeof resolveSession>> } => {
    if (!event.context.authUser)
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    return { user: event.context.authUser };
  },
);
