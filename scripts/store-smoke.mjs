import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { createApp } from '../backend/app.js';

const { app, close } = await createApp({ temporary: true });
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseURL = 'http://127.0.0.1:' + server.address().port;
const out = '.local/screens';
let browser;
try {
  await mkdir(out, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1440, height: 980 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const role = (role, name) => page.getByRole(role, { name, exact: true });
  const btn = (name) => role('button', name);
  const link = (name) => role('link', name);
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState('networkidle');
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Overflow on ' + name,
    );
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 87 });
  };
  const desktop = { width: 1440, height: 980 };
  const phone = { width: 390, height: 844 };
  await page.goto('/');
  await btn('Next game').waitFor();
  await page.getByText(/Temporary demo/).waitFor();
  await snap('desktop');
  await page.setViewportSize(phone);
  await snap('mobile');
  await btn('Next game').click();
  await btn('Previous game').click();
  await btn('Switch to Vietnamese').click();
  await page.getByText(/Bản dùng thử/).waitFor();
  await snap('vietnamese');
  await page.reload();
  await btn('Chuyển sang tiếng Anh').click();
  await link('Browse').click();
  await role('heading', 'Browse games').waitFor();
  await page.locator('.game-card').first().waitFor();
  assert.equal(await page.locator('.game-card').count(), 14);
  await btn('RPG').click();
  await page.waitForURL(/genre=RPG/);
  await role('combobox', 'Sort games').selectOption('low');
  assert.ok((await page.locator('.game-card').count()) < 14);
  await page.setViewportSize(desktop);
  const search = role('searchbox', 'Search games');
  await search.fill('witcher');
  await search.press('Enter');
  await role('heading', 'Results for “witcher”').waitFor();
  assert.equal(await page.locator('.game-card').count(), 1);
  await page.locator('.game-card a').first().click();
  await btn('Expand image').waitFor();
  await snap('detail');
  await btn('Expand image').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await btn('Add to cart').click();
  await page.reload();
  await link('View cart').click();
  await link('Sign in to check out').waitFor();
  await page.setViewportSize(phone);
  await snap('cart');
  await page.locator('.cart-line button[aria-label^="Remove"]').click();
  await btn('Undo').click();
  await link('Sign in to check out').waitFor();
  await link('Sign in to check out').click();
  await link('Create account').click();
  await snap('signup');
  await page.getByLabel('Display name').fill('Demo User');
  const email = 'student@example.test';
  const pass = 'demo-example-pass';
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await btn('Show password').click();
  assert.equal(await page.locator('#auth-password').getAttribute('type'), 'text');
  await btn('Hide password').click();
  await btn('Create account').click();
  await btn('Place demo order').waitFor();
  await snap('checkout');
  await btn('Place demo order').click();
  await page.getByText(/^DEMO-[0-9A-F]+$/).waitFor();
  await snap('receipt');
  await link('My library').click();
  await btn('Sign out').waitFor();
  await snap('library');
  await page.setViewportSize(desktop);
  await link('Discover').click();
  await page.getByRole('button', { name: /Add to wishlist · Cyberpunk/ }).click();
  await link('Wishlist (1)').click();
  await role('heading', 'Wishlist').waitFor();
  await page.locator('.game-card').first().waitFor();
  assert.equal(await page.locator('.game-card').count(), 1);
  await link('Account').click();
  await btn('Sign out').click();
  await link('Sign in').click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await btn('Sign in').click();
  await btn('Sign out').waitFor();
  await snap('account');
  await link('Wishlist (1)').click();
  await role('heading', 'Wishlist').waitFor();
  await page.getByRole('button', { name: /Remove from wishlist · Cyberpunk/ }).click();
  await page.getByText(/Tap the heart/).waitFor();
  await page.goto('/game/19');
  await btn('Add to cart').click();
  await page.locator('.notice a').click();
  await page.locator('.save-for-later').click();
  await page.getByText('Your cart is empty.').waitFor();
  await link('Wishlist (1)').click();
  await page.locator('.wish-toolbar .primary').click();
  await page.locator('.notice a').click();
  await page.locator('.cart-line').waitFor();
  await page.goto('/');
  await role('heading', 'Recently viewed').waitFor();
  await btn('Clear history').click();
  await page.reload();
  await btn('Next game').waitFor();
  assert.equal(await role('heading', 'Recently viewed').count(), 0);
  await page.goto('/search');
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    for (const img of document.images) {
      img.loading = 'eager';
      await img.decode();
    }
  });
  assert.deepEqual(errors, []);
  console.log(
    'Storefront cart, signup, demo checkout, library, wishlist, login, search and Vietnamese passed.',
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
