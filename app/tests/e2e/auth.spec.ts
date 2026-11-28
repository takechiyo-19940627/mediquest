import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Hash } from '@adonisjs/hash';
import { Scrypt } from '@adonisjs/hash/drivers/scrypt';
import { database, emptyCatalog } from './fixtures/catalog-db';
import { initializeAdministrator } from '../../server/auth/service';
const password = 'only a browser test password';
test.beforeEach(async () => {
  emptyCatalog();
  const hash = await new Hash(new Scrypt({})).make(password);
  const c = database();
  try {
    initializeAdministrator(c, 'test-admin', hash);
  } finally {
    c.close();
  }
});
test('login errors, keyboard submission, reload and logout in both themes', async ({
  page,
}, info) => {
  await page.goto('/login');
  for (const [label, theme] of [
    ['ライト', 'light'],
    ['ダーク', 'dark'],
  ] as const) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await page.getByLabel('ログインID', { exact: true }).fill('test-admin');
    await page
      .getByLabel('パスワード', { exact: true })
      .fill('wrong test password');
    await page.getByRole('button', { name: 'ログイン', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'ログインできませんでした',
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`login-${theme}.png`),
      fullPage: true,
    });
    await page.getByLabel('パスワード', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'ログイン', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('test-admin');
    await page.reload();
    await expect(page.getByRole('status')).toContainText('test-admin');
    await page.getByRole('button', { name: 'ログアウト', exact: true }).click();
    await expect(page.getByLabel('ログインID', { exact: true })).toBeVisible();
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  }
});
