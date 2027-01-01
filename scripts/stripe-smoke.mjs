// Run the production UI, API and SQLite together. Replace Stripe's HTTP client
// and hosted page with local fixtures. No real checkout is created.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { createApp } from '../backend/app.js';

const sessions = new Map();
const hosted = 'https://checkout.stripe.com/c/pay/';
const client = {
  checkout: {
    sessions: {
      create(params) {
        const id = 'cs_test_' + (sessions.size + 1);
        const session = {
          ...params,
          id,
          url: hosted + id,
          livemode: false,
          currency: 'usd',
          amount_total: params.line_items.reduce(
            (sum, item) => sum + item.price_data.unit_amount * item.quantity,
            0,
          ),
          status: 'open',
          payment_status: 'unpaid',
        };
        sessions.set(id, session);
        return session;
      },
      retrieve(id) {
        return sessions.get(id);
      },
      expire(id) {
        return Object.assign(sessions.get(id), { status: 'expired' });
      },
    },
  },
};
const { app, close } = await createApp({
  sqlitePath: ':memory:',
  stripe: { client, origin: 'https://store.example.test' },
});
const server = app.listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  let staleReceipt = false,
    enabled = true,
    closes = 0,
    checks = 0;
  const errors = [],
    starts = [];
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (request.url().startsWith(hosted))
      return route.fulfill({ contentType: 'text/html', body: '<h1>Hosted checkout fixture</h1>' });
    if (origin !== baseURL) {
      errors.push('Unexpected external navigation');
      return route.abort();
    }
    if ((!enabled || staleReceipt) && pathname === '/api/session') {
      const response = await route.fetch();
      const json = await response.json();
      if (!enabled) delete json.stripeEnabled;
      if (staleReceipt) {
        staleReceipt = false;
        json.orders.push({ id: 99, items: [] });
      }
      return route.fulfill({ response, json });
    }
    if (pathname === '/api/stripe/checkout') {
      starts.push(request.postDataJSON());
      // Introduce a malformed redirect after a genuine open personal checkout.
      // Switching to a company purchase should now require explicit closure.
      if (starts.length === 1) {
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        return route.fulfill({ json: { url: 'https://example.invalid/checkout' } });
      }
      return route.continue();
    }
    if (pathname === '/api/stripe/cancel') {
      closes++;
      assert.equal(request.method(), 'POST');
      assert.deepEqual(request.postDataJSON(), {});
      return route.continue();
    }
    if (pathname.startsWith('/api/stripe/status/')) {
      const id = pathname.split('/').at(-1);
      if (id === 'cs_test_review') return route.fulfill({ json: { status: 'review' } });
      if (id === 'cs_test_unmatched') return route.fulfill({ json: { status: 'paid', orderId: 98 } });
      if (id === 'cs_test_wrongmethod') {
        staleReceipt = true;
        return route.fulfill({ json: { status: 'paid', orderId: 99 } });
      }
      if (id === 'cs_test_3') checks++;
      return route.continue();
    }
    if (pathname === '/api/checkout') errors.push('Unexpected demo submission');
    return route.continue();
  });
  const role = (role, name) => page.getByRole(role, { name, exact: true });
  const button = (name) => role('button', name);
  const link = (name) => role('link', name);
  const fit = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto('/game/18');
  await button('Add to cart').click();
  await page.locator('.notice a').click();
  await link('Sign in to check out').click();
  await link('Create account').click();
  await page.getByLabel('Display name').fill('Stripe Demo');
  await page.getByLabel('Email').fill('checkout@example.test');
  await page.getByLabel('Password', { exact: true }).fill('sample-checkout');
  await button('Create account').click();
  const proceed = button('Continue to Stripe');
  const closeOpen = button('Close open checkout');
  await proceed.waitFor();
  assert.ok(await role('radio', 'Personal').isChecked());
  await fit();
  await proceed.click();
  await page.getByText(/Could not open Stripe/).waitFor();
  await closeOpen.waitFor();
  assert.equal(closes, 0);
  await role('radio', 'Business').check();
  await page.getByText(/company billing details/).waitFor();
  await button('Switch to Vietnamese').click();
  await button('Tiếp tục với Stripe').waitFor();
  await fit();
  await button('Chuyển sang tiếng Anh').click();
  await proceed.click();
  await closeOpen.click();
  await link('Review order').click();
  await role('radio', 'Business').check();
  await proceed.evaluate((b) => {
    b.click();
    b.click();
  });
  await page.waitForURL(hosted + 'cs_test_2');
  assert.equal(starts.length, 3);
  assert.deepEqual(starts[0], { productIds: [18], expectedTotalCents: 999, buyerType: 'individual' });
  assert.deepEqual(starts[2], { ...starts[0], buyerType: 'business' });
  await page.goto('/cart/payment?stripe=cancelled');
  await closeOpen.waitFor();
  assert.equal(closes, 1);
  await fit();
  await closeOpen.click();
  await page.getByText(/Checkout closed/).waitFor();
  assert.equal(closes, 2);
  await link('Cart (1)').waitFor();

  assert.equal(sessions.get('cs_test_2').status, 'expired');
  await link('Review order').click();
  await role('radio', 'Business').check();
  await proceed.click();
  await page.waitForURL(hosted + 'cs_test_3');
  // An additional item should survive confirmation of the earlier checkout.
  await page.goto('/game/19');
  await button('Add to cart').click();
  await link('Cart (2)').waitFor();
  const success = '/cart/payment?stripe=success&session_id=';
  for (const [id, message] of [
    ['', /unavailable for your account/],
    ['cs_test_unknown', /unavailable for your account/],
    ['cs_test_review', /needs review/],
    ['cs_test_2', /checkout expired/],
    ['cs_test_unmatched', /could not verify/],
    ['cs_test_wrongmethod', /could not verify/],
  ]) {
    await page.goto(success + id);
    await page.getByText(message).waitFor();
    await link('Cart (2)').waitFor();
  }
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(success + 'cs_test_3');
  await button('Check again').waitFor({ timeout: 15000 });
  assert.equal(checks, 4);
  await link('Cart (2)').waitFor();
  Object.assign(sessions.get('cs_test_3'), { status: 'complete', payment_status: 'paid' });
  await button('Check again').click();
  await page.waitForURL(/\/order\/\d+$/);
  await page.getByText(/^DEMO-[0-9A-F]+$/).waitFor();
  await page.getByText('Stripe test mode · Business').waitFor();
  await link('Cart (1)').click();
  await page.locator('.cart-line').getByText('Cyberpunk 2077').waitFor();
  enabled = false;
  await page.goto('/cart/payment');
  await button('Place demo order').waitFor();
  assert.equal(await proceed.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Stripe browser fixtures passed for personal and business checkout, cancellation, status, receipt and demo fallback.',
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
