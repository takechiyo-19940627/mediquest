import { SourceError, safeSourceError } from '../services/source-errors';
import { createError, getHeader, setHeader } from 'h3';
import type { H3Event } from 'h3';
import { localOrigin, requireLocalRequest } from '../services/local-admin';
import { AuthError } from './validation';
export function guardAuthRequest(event: H3Event) {
  setHeader(event, 'Cache-Control', 'no-store');
  try {
    requireLocalRequest(process.env, {
      remoteAddress: event.node.req.socket.remoteAddress,
      host: getHeader(event, 'host'),
      origin: getHeader(event, 'origin'),
    });
    if (
      event.method !== 'GET' &&
      (getHeader(event, 'origin') !== localOrigin(process.env).origin ||
        !/^application\/json(?:\s*;.*)?$/i.test(
          getHeader(event, 'content-type') ?? '',
        ))
    )
      throw new AuthError(403);
    if (getHeader(event, 'sec-fetch-site') === 'cross-site')
      throw new AuthError(403);
  } catch {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' });
  }
}
export function safeAuthError(error: unknown): never {
  throw createError({
    statusCode:
      error instanceof AuthError
        ? error.status
        : error instanceof SourceError
          ? safeSourceError(error).status
          : 500,
    statusMessage: 'Authentication failed',
    message:
      error instanceof AuthError ? error.message : '処理できませんでした。',
  });
}
