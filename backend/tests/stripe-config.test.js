import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configureStripe } from '../stripe.js';

const environment = {
  STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  STORE_ORIGIN: 'https://store.example.test/',
};
const persistent = { hosted: true, temporary: false, sqlitePath: '/state/risen/store.sqlite' };

test('Stripe is opt-in and rejects live or incomplete credentials before any network request', async () => {
  assert.equal(await configureStripe({}, { temporary: true }), null);
  for (const invalid of [
    { STRIPE_SECRET_KEY: 'sk_live_fixture' },
    { STRIPE_SECRET_KEY: '' },
    { STRIPE_WEBHOOK_SECRET: '' },
    { STRIPE_WEBHOOK_SECRET: 'invalid' },
  ]) {
    await assert.rejects(configureStripe({ ...environment, ...invalid }, persistent), /sandbox secret/);
  }
});

test('Stripe requires durable storage and a fixed HTTPS return origin on hosted instances', async () => {
  for (const change of [{ temporary: true }, { sqlitePath: ':memory:' }]) {
    await assert.rejects(configureStripe(environment, { ...persistent, ...change }), /persistent storage/);
  }
  for (const STORE_ORIGIN of [
    undefined,
    'http://example.test',
    'http://localhost:5000',
    'https://example.test/path',
    'https://user@example.test',
    'https://example.test?query=1',
  ]) {
    await assert.rejects(configureStripe({ ...environment, STORE_ORIGIN }, persistent), /STORE_ORIGIN/);
  }
  const configured = await configureStripe(environment, persistent);
  assert.equal(configured.origin, 'https://store.example.test');
  assert.equal(typeof configured.client.checkout.sessions.create, 'function');
  const local = await configureStripe(
    { ...environment, STORE_ORIGIN: 'http://127.0.0.1:5000' },
    { hosted: false, sqlitePath: '.local/test.sqlite' },
  );
  assert.equal(local.origin, 'http://127.0.0.1:5000');
});
