// After pnpm build, run with CHROME_PATH set to a local Chromium executable.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { createApp } from '../backend/app.js';

const adminEmail = randomUUID() + '@example.test';
const adminPassword = randomUUID();
const { app, close } = await createApp({ adminEmail, adminPassword, sqlitePath: ':memory:' });
const server = app.listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.locator('[name="' + name + '"]');
  const modal = page.getByRole('dialog');
  const title = 'Admin test game';
  const row = page.locator('.admin-row').filter({ hasText: title });
  const readGame = async () => {
    const response = await page.request.get(url + '/api/products');
    assert.equal(response.status(), 200);
    return (await response.json()).products.find((game) => game.title === title);
  };

  await page.goto(url + '/admin');
  await page.waitForURL('**/user/signin');
  await field('email').fill(adminEmail);
  await field('password').fill(adminPassword);
  await page.locator('main').getByRole('button', { name: 'Sign in' }).click();
  await button('All games').waitFor();
  const catalog = (await (await page.request.get(url + '/api/products')).json()).products;
  const missing = catalog.filter((p) => !p.description || !p.descriptionVi).length;
  const rows = page.locator('.admin-row');
  assert.equal(await rows.count(), catalog.length);
  await page.getByRole('combobox', { name: 'Filter by genre' }).selectOption('Adventure');
  const adventures = catalog.filter((product) => product.genre === 'Adventure');
  const sort = page.getByRole('combobox', { name: 'Sort games' });
  const names = () => rows.locator('a').allTextContents();
  await sort.selectOption('title');
  assert.deepEqual(
    await names(),
    adventures.map((game) => game.title).sort((a, b) => a.localeCompare(b, 'en')),
  );
  for (const order of ['low', 'high']) {
    await sort.selectOption(order);
    const prices = (await rows.locator('.admin-price').allTextContents()).map((value) =>
      Math.round(Number(value.replace(/[^0-9.]/g, '')) * 100),
    );
    assert.deepEqual(
      prices,
      adventures.map((game) => game.priceCents).sort((a, b) => (order === 'low' ? a - b : b - a)),
    );
  }
  await button('Clear filters').click();
  await button('Add game').click();
  await field('title').fill(title);
  await field('genre').fill('Adventure');
  await field('price').fill('12.345');
  assert.equal(await field('price').evaluate((input) => input.checkValidity()), false);
  await field('price').fill('12.34');
  await field('cover').fill('/media/11-cover.webp');
  await field('descriptionVi').fill('Trò chơi thử nghiệm');
  await field('screenshots').fill('/media/11-1.webp\n/media/11-2.webp');
  const preview = modal.locator('.admin-preview');
  await preview.getByRole('heading', { name: title }).waitFor();
  assert.equal(await preview.locator('.game-price').textContent(), '$12.34');
  assert.equal(await preview.locator('img').getAttribute('src'), '/media/11-cover.webp');
  await preview.getByRole('button', { name: 'VI' }).click();
  await preview.getByText('Trò chơi thử nghiệm').waitFor();
  await button('Save game').click();
  await row.getByText(/\$12\.34/).waitFor();
  await button('Missing translations').click();
  assert.equal(await rows.count(), missing + 1);
  assert.equal(await row.count(), 1);
  await button('No screenshots').click();
  assert.equal(await row.count(), 0);
  const saved = await readGame();
  assert.equal(saved.priceCents, 1234);
  assert.equal(saved.cover, saved.hero);
  assert.equal(saved.descriptionVi, 'Trò chơi thử nghiệm');
  assert.deepEqual(saved.screenshots, ['/media/11-1.webp', '/media/11-2.webp']);

  await page.reload();
  await page.locator('main').getByRole('searchbox').fill(title);
  assert.equal(await page.locator('.admin-row').count(), 1);
  await button('Switch to Vietnamese').click();
  await page.setViewportSize({ width: 375, height: 720 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await button('Sửa ' + title).click();
  assert.equal(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  assert.equal(await field('price').inputValue(), '12.34');
  await field('price').fill('0,5');
  assert.equal(await preview.locator('.game-price').textContent(), '$0.50');
  await button('Lưu trò chơi').click();
  await row.getByText(/\$0\.50/).waitFor();
  assert.equal((await readGame()).priceCents, 50);

  page.once('dialog', (dialog) => dialog.dismiss());
  await button('Xóa ' + title).click();
  assert.equal(await row.count(), 1);
  page.once('dialog', (dialog) => dialog.accept());
  await button('Xóa ' + title).click();
  await row.waitFor({ state: 'detached' });
  assert.equal(await readGame(), undefined);
  assert.deepEqual(errors, []);
  console.log('Admin passed: catalog filters, sorting, preview, add, mobile edit and deletion.');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
