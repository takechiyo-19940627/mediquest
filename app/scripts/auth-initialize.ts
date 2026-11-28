import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { Hash } from '@adonisjs/hash';
import { Scrypt } from '@adonisjs/hash/drivers/scrypt';
import { openDatabase } from '../server/db/connection.ts';
import { initializeAdministrator } from '../server/auth/service.ts';
import {
  normalizeLoginId,
  validatePassword,
} from '../server/auth/validation.ts';

// Use the same driver and defaults as nuxt-auth-utils's hashPassword outside Nitro.
async function readCredentials() {
  if (!process.stdin.isTTY) {
    let raw = '';
    for await (const chunk of process.stdin) {
      raw += chunk;
      if (Buffer.byteLength(raw) > 4096) throw new Error('Input too large');
    }
    return JSON.parse(raw) as { loginId: unknown; password: unknown };
  }
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!muted) process.stdout.write(chunk);
      callback();
    },
  });
  const reader = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    const loginId = await reader.question('ログインID: ');
    process.stdout.write('パスワード（非表示）: ');
    muted = true;
    const password = await reader.question('');
    process.stdout.write('\n');
    return { loginId, password };
  } finally {
    reader.close();
  }
}
try {
  const input = await readCredentials();
  const loginId = normalizeLoginId(input.loginId);
  const password = validatePassword(input.password);
  const hash = await new Hash(new Scrypt({})).make(password);
  const connection = openDatabase();
  try {
    initializeAdministrator(connection, loginId, hash);
  } finally {
    connection.close();
  }
  console.log('既存管理者のログイン情報を設定しました。');
} catch {
  console.error(
    '設定できませんでした。入力、DB移行、管理者の初期化済み状態を確認してください。',
  );
  process.exitCode = 1;
}
