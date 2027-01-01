import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import Stripe from 'stripe';
import { createApp } from '../app.js';
import catalog from '../catalog.json' with { type: 'json' };

const origin = 'https://store.example.test';
const customer = { name: 'Customer', email: 'customer@example.test', password: 'test-password' };
const admin = { email: 'admin@example.test', password: 'local-admin-fixture' };
const [game, otherGame] = catalog.filter((product) => product.priceCents >= 50);
const cart = { productIds: [game.id], expectedTotalCents: game.priceCents, buyerType: 'individual' };
const paid = { status: 'complete', payment_status: 'paid' };
const start = '/stripe/checkout';
const status = (session) => '/stripe/status/' + session.id;

// Use Stripe's real signing and verification helpers, but never its network transport.
function offlineStripe() {
  const client = new Stripe('sk_test_offline', {
    maxNetworkRetries: 0,
    httpClient: {
      getClientName: () => 'offline',
      makeRequest: () => assert.fail('Unexpected Stripe HTTP request'),
    },
  });
  const checkouts = [];
  client.checkout.sessions.create = async (params, options) => {
    const id = 'cs_test_' + randomBytes(16).toString('hex');
    const session = {
      ...params,
      id,
      object: 'checkout.session',
      url: 'https://checkout.stripe.com/c/pay/' + id,
      livemode: false,
      currency: 'usd',
      amount_total: params.line_items.reduce(
        (sum, line) => sum + line.quantity * line.price_data.unit_amount,
        0,
      ),
      status: 'open',
      payment_status: 'unpaid',
    };
    checkouts.push({ session, options });
    return structuredClone(session);
  };
  function findSession(id) {
    const found = checkouts.find((entry) => entry.session.id === id);
    assert.ok(found, 'Unknown Stripe fixture');
    return found.session;
  }
  client.checkout.sessions.retrieve = async (id) => structuredClone(findSession(id));
  client.checkout.sessions.expire = async (id) => {
    const session = findSession(id);
    assert.equal(session.status, 'open');
    session.status = 'expired';
    return structuredClone(session);
  };
  return { checkouts, stripe: { client, origin, webhookSecret: 'whsec_local_fixture' } };
}

async function storage(t) {
  if (!process.env.TEST_DATABASE_URL) return { sqlitePath: ':memory:' };
  const { Client } = await import('pg');
  const url = new URL(process.env.TEST_DATABASE_URL);
  const schema = 'risen_stripe_test_' + randomBytes(8).toString('hex');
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

async function serve(t, { enabled = true, withAdmin = false } = {}) {
  const { stripe, checkouts } = offlineStripe();
  const { app, close } = await createApp({
    ...(await storage(t)),
    ...(enabled && { stripe }),
    ...(withAdmin && { adminEmail: admin.email, adminPassword: admin.password }),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function browser() {
    let cookie = '';
    return async (method, path, body, expected = 200) => {
      const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify(body),
        redirect: 'error',
      });
      const header = response.headers.get('set-cookie');
      if (header) cookie = header.split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      assert.equal(response.status, expected, method + ' ' + path + ' ' + (data?.error || ''));
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return data;
    };
  }

  // Preserve whitespace and the event ID across retries to exercise raw-body verification.
  function event(session, type = 'checkout.session.completed') {
    const payload =
      JSON.stringify(
        {
          id: 'evt_' + randomBytes(12).toString('hex'),
          object: 'event',
          type,
          livemode: session.livemode,
          data: { object: session },
        },
        null,
        2,
      ) + '\n';
    const signature = stripe.client.webhooks.generateTestHeaderString({
      payload,
      secret: stripe.webhookSecret,
    });
    return async (expected = 200, header = signature) => {
      const response = await fetch(base + '/stripe/webhook', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(header && { 'Stripe-Signature': header }) },
        body: payload,
      });
      assert.equal(response.status, expected, await response.text());
    };
  }
  return { browser, checkouts, event, sessions: stripe.client.checkout.sessions };
}

test('disabled Stripe leaves the original demo checkout available', async (t) => {
  const { browser, checkouts } = await serve(t, { enabled: false });
  const buyer = browser();
  assert.ok(!(await buyer('GET', '/session')).stripeEnabled);
  assert.ok(!(await buyer('POST', '/signup', customer, 201)).stripeEnabled);
  await buyer('POST', start, cart, 404);
  await buyer('GET', '/stripe/status/cs_test_example', undefined, 404);
  const { order } = await buyer('POST', '/checkout', cart, 201);
  assert.equal(order.totalCents, game.priceCents);
  assert.equal(checkouts.length, 0);
});

test('Stripe validates the cart before checkout, resumes identical requests and replaces expired sessions', async (t) => {
  const { browser, checkouts } = await serve(t);
  const buyer = browser();
  assert.equal((await buyer('GET', '/session')).stripeEnabled, true);
  await buyer('POST', start, cart, 401);
  assert.equal((await buyer('POST', '/signup', customer, 201)).stripeEnabled, true);
  assert.equal((await browser()('POST', '/signin', customer)).stripeEnabled, true);
  await buyer('POST', '/checkout', cart, 409);
  for (const productIds of [[], [game.id, game.id], ['1'], [-1]]) {
    await buyer('POST', start, { ...cart, productIds }, 400);
  }
  await buyer('POST', start, { ...cart, buyerType: 'unknown' }, 400);
  await buyer('POST', start, { ...cart, expectedTotalCents: undefined }, 400);
  await buyer('POST', start, { ...cart, productIds: [2147483647] }, 409);
  await buyer('POST', start, { ...cart, expectedTotalCents: game.priceCents + 1 }, 409);
  assert.equal(checkouts.length, 0);

  const result = await buyer('POST', start, cart);
  const { session, options } = checkouts[0];
  assert.deepEqual(result, { url: session.url });
  assert.equal(session.mode, 'payment');
  assert.ok(options.idempotencyKey);
  assert.equal(session.metadata.buyer_type, 'individual');
  assert.ok(session.client_reference_id);
  assert.equal(session.metadata.attempt_id, session.client_reference_id);
  assert.equal(new URL(session.success_url).origin, origin);
  assert.match(session.success_url, /\{CHECKOUT_SESSION_ID\}/);
  assert.equal(new URL(session.cancel_url).origin, origin);
  assert.equal(session.line_items[0].price_data.unit_amount, game.priceCents);
  assert.equal(session.line_items[0].price_data.currency, 'usd');
  assert.equal(session.line_items[0].quantity, 1);
  assert.deepEqual(await buyer('POST', start, cart), result);
  const different = { ...cart, productIds: [otherGame.id], expectedTotalCents: otherGame.priceCents };
  await buyer('POST', start, different, 409);
  assert.equal(checkouts.length, 1);
  assert.equal((await buyer('GET', status(session))).status, 'pending');
  session.status = 'expired';
  assert.equal((await buyer('GET', status(session))).status, 'expired');
  assert.notEqual((await buyer('POST', start, different)).url, session.url);
  assert.equal(checkouts.length, 2);
  assert.equal((await buyer('POST', '/stripe/cancel', {})).status, 'expired');
  assert.equal(checkouts[1].session.status, 'expired');
  assert.equal((await buyer('POST', '/stripe/cancel', {})).status, 'expired');
  assert.deepEqual((await buyer('GET', '/orders')).orders, []);
});

test('concurrent checkout starts share one Stripe session', async (t) => {
  const { browser, checkouts, sessions } = await serve(t);
  const buyer = browser();
  await buyer('POST', '/signup', customer, 201);
  const create = sessions.create;
  sessions.create = async (...args) => {
    await setImmediate(); // Allow both local requests to arrive before returning a URL.
    return create(...args);
  };
  const [first, second] = await Promise.all([buyer('POST', start, cart), buyer('POST', start, cart)]);
  assert.deepEqual(first, second);
  assert.equal(checkouts.length, 1);
  assert.equal(first.url, checkouts[0].session.url);
});

test('a lost checkout response retries with the original idempotency key and recovers the same URL', async (t) => {
  const { browser, checkouts, sessions } = await serve(t);
  const buyer = browser();
  await buyer('POST', '/signup', customer, 201);
  const create = sessions.create;
  const calls = [];
  sessions.create = async (params, options) => {
    calls.push({ params, options });
    // Stripe created the session, but the first response never reached the store.
    const prior = checkouts.find((entry) => entry.options.idempotencyKey === options.idempotencyKey);
    if (prior) return structuredClone(prior.session);
    const session = await create(params, options);
    if (calls.length === 1) throw new Error('local provider timeout');
    return session;
  };
  const failure = await buyer('POST', start, cart, 502);
  assert.doesNotMatch(failure.error, /local provider timeout/);
  assert.deepEqual((await buyer('GET', '/orders')).orders, []);
  const retry = await buyer('POST', start, cart);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].options.idempotencyKey);
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(checkouts.length, 1);
  assert.equal(retry.url, checkouts[0].session.url);
  Object.assign(checkouts[0].session, paid);
  assert.equal((await buyer('GET', status(checkouts[0].session))).status, 'paid');
});

test('business checkout keeps its price snapshot and one private receipt across webhook and browser retries', async (t) => {
  const { browser, checkouts, event } = await serve(t, { withAdmin: true });
  const buyer = browser();
  const other = browser();
  const editor = browser();
  await buyer('POST', '/signup', customer, 201);
  await other('POST', '/signup', { ...customer, email: 'other@example.test' }, 201);
  await editor('POST', '/signin', admin);
  await buyer('PUT', '/wishlist/' + game.id);
  const business = {
    productIds: [game.id, otherGame.id],
    buyerType: 'business',
    expectedTotalCents: game.priceCents + otherGame.priceCents,
  };
  await buyer('POST', start, business);
  const { session } = checkouts[0];
  assert.equal(session.metadata.buyer_type, 'business');
  assert.equal(session.billing_address_collection, 'required');
  assert.equal(session.invoice_creation.enabled, true);
  assert.equal(session.name_collection.business.enabled, true);
  assert.equal(session.amount_total, business.expectedTotalCents);
  await browser()('GET', status(session), undefined, 401);
  await other('GET', status(session), undefined, 404);
  await editor('PATCH', '/products/' + game.id, { priceCents: 123, title: 'Renamed' });
  Object.assign(session, paid);
  const deliver = event(session);
  const [returned] = await Promise.all([buyer('GET', status(session)), deliver()]);
  await deliver();
  const { orders, wishlist } = await buyer('GET', '/session');
  assert.equal(orders.length, 1);
  const [order] = orders;
  assert.deepEqual(returned, { status: 'paid', orderId: order.id });
  assert.deepEqual(await buyer('GET', status(session)), returned);
  assert.equal(order.paymentMethod, 'stripe_test');
  assert.equal(order.buyerType, 'business');
  assert.equal(order.totalCents, business.expectedTotalCents);
  assert.equal(order.items.length, 2);
  const item = order.items.find((line) => line.productId === game.id);
  assert.equal(item.priceCents, game.priceCents);
  assert.equal(item.title, game.title);
  assert.deepEqual(wishlist, []);
  assert.deepEqual((await other('GET', '/orders')).orders, []);
  await other('GET', status(session), undefined, 404);
  await buyer('POST', start, { ...business, expectedTotalCents: 123 + otherGame.priceCents }, 409);
});

test('unpaid completion stays pending until the signed asynchronous payment confirmation', async (t) => {
  const { browser, checkouts, event } = await serve(t);
  const buyer = browser();
  await buyer('POST', '/signup', customer, 201);
  await buyer('POST', start, cart);
  const { session } = checkouts[0];
  session.status = 'complete';
  await event(session)();
  assert.equal((await buyer('GET', status(session))).status, 'pending');
  assert.deepEqual((await buyer('GET', '/orders')).orders, []);
  Object.assign(session, paid);
  await event(session, 'checkout.session.async_payment_succeeded')();
  const { orders } = await buyer('GET', '/orders');
  assert.equal(orders.length, 1);
  assert.equal(orders[0].buyerType, 'individual');
  assert.equal((await buyer('GET', status(session))).orderId, orders[0].id);
});

test('unverified and live events cannot fulfill orders, and browser return can recover a missed webhook', async (t) => {
  const { browser, checkouts, event } = await serve(t);
  const buyer = browser();
  await buyer('POST', '/signup', customer, 201);
  await buyer('POST', start, cart);
  const { session } = checkouts[0];
  Object.assign(session, paid);
  const deliver = event(session);
  await deliver(400, null);
  await deliver(400, 'invalid');
  await event({ ...session, livemode: true })(400);
  await event(session, 'checkout.session.expired')();
  assert.deepEqual((await buyer('GET', '/orders')).orders, []);
  const result = await buyer('GET', status(session));
  assert.equal(result.status, 'paid');
  await deliver();
  const { orders } = await buyer('GET', '/orders');
  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, result.orderId);
});

// The signed event appears valid. The current session returned by Stripe disagrees.
for (const [field, value] of [
  ['amount_total', game.priceCents + 1],
  ['currency', 'eur'],
  ['client_reference_id', 'different-checkout'],
  ['mode', 'subscription'],
  ['livemode', true],
]) {
  test('payment requires review when retrieved ' + field + ' differs', async (t) => {
    const { browser, checkouts, event } = await serve(t);
    const buyer = browser();
    await buyer('POST', '/signup', customer, 201);
    await buyer('POST', start, cart);
    const { session } = checkouts[0];
    Object.assign(session, paid);
    const deliver = event(session);
    session[field] = value;
    await deliver();
    assert.equal((await buyer('GET', status(session))).status, 'review');
    assert.deepEqual((await buyer('GET', '/orders')).orders, []);
  });
}
