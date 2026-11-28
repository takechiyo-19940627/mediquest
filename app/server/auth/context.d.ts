import type { resolveSession } from '../auth/service';
declare module 'h3' {
  interface H3EventContext {
    authUser?: ReturnType<typeof resolveSession>;
  }
}
export {};
