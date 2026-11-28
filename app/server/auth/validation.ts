export class AuthError extends Error {
  readonly status: number;
  constructor(status = 401) {
    super(
      status === 429
        ? 'しばらく待ってから再試行してください。'
        : status === 400
          ? '入力内容を確認してください。'
          : 'ログイン情報を確認してください。',
    );
    this.status = status;
  }
}
export function normalizeLoginId(value: unknown) {
  if (typeof value !== 'string' || value.length > 128) throw new AuthError(400);
  const id = value.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,64}$/.test(id)) throw new AuthError(400);
  return id;
}
export function validatePassword(value: unknown): string {
  if (
    typeof value !== 'string' ||
    [...value].length < 15 ||
    [...value].length > 128 ||
    Buffer.byteLength(value, 'utf8') > 512
  )
    throw new AuthError(400);
  return value;
}
