import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { createApi } from '../api.js';

const catalog = [
  { id: 4, title: 'Blue', genre: 'RPG', cover: '/media/blue.webp', priceCents: 1950 },
  { id: 9, title: 'Green', genre: 'Adventure', cover: '/media/green.webp', priceCents: 599 },
  { id: 10, title: 'Red', genre: 'Adventure', cover: '/media/red.webp', priceCents: 299 },
];
const customer = { name: 'Customer', email: 'customer@example.test', password: 'test-password' };
const admin = { email: 'admin@example.test', password: 'test-administrator' };

// Opt in to Postgres using a dedicated local test database. Each test creates
// and drops its own randomly named schema, never touching a deployed catalog.
async function storage(t) {
  if (!process.env.TEST_DATABASE_URL) {
    const directory = await mkdtemp('backend/tests/db-');
    t.after(() => rm(directory, { recursive: true, force: true }));
    return { sqlitePath: join(directory, 'test.db') };
  }
  const { Client } = await import('pg');
  const url = new URL(process.env.TEST_DATABASE_URL);
  const schema = 'risen_test_' + randomBytes(8).toString('hex');
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query('CREATE SCHEMA ' + schema);
  } catch (error) {
    await client.end();
    throw error;
  }
  t.after(async () => {
    try {
      await client.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await client.end();
    }
  });
  url.searchParams.set('options', '-csearch_path=' + schema);
  return { databaseUrl: url.href };
}

async function serve(t, options) {
  const api = await createApi({ catalog, ...options });
  const app = express();
  app.use(express.json());
  app.use('/api', api.router);
  app.use((error, req, res, next) => {
    if (!error.status) console.error(error);
    res.status(error.status || 500).json({ error: error.message });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await new Promise((resolve) => server.close(resolve));
    await api.close();
  }
  t.after(close);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function browser() {
    let cookie = '';
    return async (method, path, body, expected = 200) => {
      const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify(body),
      });
      const header = response.headers.get('set-cookie');
      if (header) {
        cookie = header.split(';')[0];
        assert.match(header, /HttpOnly/);
        assert.match(header, /SameSite=Lax/);
      }
      const data = response.status === 204 ? null : await response.json();
      if (Array.isArray(expected)) {
        assert.ok(expected.includes(response.status), `${method} ${path} ${response.status}`);
        return response.status;
      }
      assert.equal(response.status, expected, `${method} ${path} ${data?.error ?? ''}`);
      if (expected >= 400) assert.equal(typeof data.error, 'string');
      return data;
    };
  }
  return { browser, close };
}

test('user sessions, roles, wishlist and authentication state', async (t) => {
  const { browser } = await serve(t, await storage(t));
  const member = browser();
  const guest = browser();
  assert.deepEqual(await member('GET', '/session'), { user: null, wishlist: [], orders: [] });
  await guest('GET', '/orders', undefined, 401);
  await guest('POST', '/checkout', { productIds: [9] }, 401);
  await guest('POST', '/signup', { ...customer, password: 'short' }, 400);
  const { user } = await member('POST', '/signup', { ...customer, isAdmin: true }, 201);
  assert.deepEqual(user, {
    id: user.id,
    name: customer.name,
    email: customer.email,
    isAdmin: false,
  });
  await guest('POST', '/signup', { ...customer, email: customer.email.toUpperCase() }, 409);
  await member('POST', '/products', catalog[0], 403);
  await member('PATCH', '/products/4', { title: 'New' }, 403);
  await member('DELETE', '/products/4', undefined, 403);
  await member('PUT', '/wishlist/71', undefined, 404);
  assert.deepEqual((await member('PUT', '/wishlist/4')).wishlist, [4]);
  assert.deepEqual((await member('PUT', '/wishlist/4')).wishlist, [4]);
  assert.deepEqual((await guest('GET', '/session')).wishlist, []);
  await member('POST', '/logout', undefined, 204);
  assert.equal((await member('GET', '/session')).user, null);
  await member('POST', '/signin', { ...customer, password: 'another-password' }, 401);
  assert.deepEqual((await member('POST', '/signin', customer)).wishlist, [4]);
  assert.deepEqual((await member('DELETE', '/wishlist/4')).wishlist, []);
});

test('checkout computes prices, keeps orders private and rolls back duplicate or stale carts', async (t) => {
  const { browser } = await serve(t, await storage(t));
  const member = browser();
  const other = browser();
  await member('POST', '/signup', customer, 201);
  await other('POST', '/signup', { ...customer, email: 'other@example.test' }, 201);
  await member('PUT', '/wishlist/4');
  for (const productIds of [[], [4, 4], [1.2], ['9'], [null]]) {
    await member('POST', '/checkout', { productIds }, 400);
  }
  await member('POST', '/checkout', { productIds: [4, 99] }, 409);
  await member('POST', '/checkout', { productIds: [4], expectedTotalCents: 123 }, 409);
  const { order } = await member(
    'POST',
    '/checkout',
    { productIds: [9, 4], expectedTotalCents: 2549 },
    201,
  );
  assert.equal(order.totalCents, 2549);
  assert.deepEqual(
    order.items.map((i) => i.title),
    ['Blue', 'Green'],
  );
  for (const item of order.items) assert.match(item.code, /^DEMO-[A-F0-9]+$/);
  await member('POST', '/checkout', { productIds: [10, 9] }, 409);
  await member('PUT', '/wishlist/9', undefined, 409);
  assert.deepEqual((await member('GET', '/session')).wishlist, []);
  assert.deepEqual((await member('GET', '/orders')).orders, [order]);
  assert.deepEqual((await other('GET', '/orders')).orders, []);
  const purchase = () => member('POST', '/checkout', { productIds: [10] }, [201, 409]);
  const results = await Promise.all([purchase(), purchase()]);
  assert.deepEqual(results.sort(), [201, 409]);
  assert.equal((await member('GET', '/orders')).orders.length, 2);
});

test('admin edits survive a restart and preserve customer receipts', async (t) => {
  const options = { ...(await storage(t)), adminEmail: admin.email, adminPassword: admin.password };
  const { browser, close } = await serve(t, options);
  const editor = browser();
  // On PostgreSQL, a second app instance must see the first one's changes.
  const member = options.databaseUrl ? (await serve(t, options)).browser() : browser();
  assert.equal((await editor('POST', '/signin', admin)).user.isAdmin, true);
  assert.equal((await member('GET', '/products')).products.length, 3);
  await editor('POST', '/products', { ...catalog[0], priceCents: 1.99 }, 400);
  await editor('POST', '/products', { ...catalog[0], cover: '/media/missing.webp' }, 400);
  const { product } = await editor('POST', '/products', { ...catalog[0], title: 'New' }, 201);
  assert.equal(product.id, 11);
  assert.equal(product.hero, catalog[0].cover);
  assert.equal((await member('GET', '/products')).products.length, 4);
  assert.equal((await member('GET', '/products/11')).product.title, 'New');
  await member('POST', '/signup', customer, 201);
  await member('PUT', '/wishlist/4');
  const { order } = await member('POST', '/checkout', { productIds: [9] }, 201);
  await editor('PATCH', '/products/11', { title: 'Gold', priceCents: 99 });
  assert.equal((await member('GET', '/products/11')).product.title, 'Gold');
  assert.equal((await member('GET', '/products')).products[0].priceCents, 99);
  await member('GET', '/products/4');
  await editor('DELETE', '/products/4', undefined, 204);
  await member('GET', '/products/4', undefined, 404);
  assert.equal((await member('GET', '/products')).products.length, 3);
  await editor('DELETE', '/products/9', undefined, 204);
  await close();

  const restart = await serve(t, options);
  const restored = restart.browser();
  await restored('GET', '/products/4', undefined, 404);
  const { product: edited } = await restored('GET', '/products/11');
  assert.equal(edited.title, 'Gold');
  assert.equal(edited.priceCents, 99);
  const session = await restored('POST', '/signin', customer);
  assert.deepEqual(session.wishlist, []);
  assert.deepEqual(session.orders, [order]);
});
