import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { createApp } from '../app.js';

async function serve(t, options = {}) {
  const { app, close } = await createApp({ sqlitePath: ':memory:', ...options });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await close();
  });

  // Exercise the original Host header and raw Brotli bytes as a reverse proxy would.
  return async (path, headers = {}, body) => {
    const method = body === undefined ? 'GET' : 'POST';
    const req = request({ host: '127.0.0.1', port: server.address().port, path, method, headers });
    const response = once(req, 'response');
    req.end(body);
    const [res] = await response;
    const chunks = [];
    for await (const chunk of res) chunks.push(chunk);
    return { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) };
  };
}

function json(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers['content-type'], /^application\/json/);
  if (status >= 400) assert.equal(response.headers['cache-control'], 'no-store');
  return JSON.parse(response.body);
}

test('health and unknown API routes are independent of the SPA fallback', async (t) => {
  const send = await serve(t);
  assert.deepEqual(json(await send('/healthz'), 200), { status: 'ok' });
  const missing = await send('/api/unknown', { accept: 'text/html' });
  assert.equal(typeof json(missing, 404).error, 'string');
});

test('catalog list and details support conditional requests, private data stays uncached', async (t) => {
  const send = await serve(t);
  const list = '/api/products';
  const first = await send(list);
  const detail = list + '/' + json(first, 200).products[0].id;
  for (const [path, response] of [
    [list, first],
    [detail, await send(detail)],
  ]) {
    assert.equal(response.status, 200);
    const etag = response.headers.etag;
    assert.ok(etag);
    assert.equal(response.headers['cache-control'], 'public, no-cache');
    const fresh = await send(path, { 'if-none-match': etag });
    assert.equal(fresh.status, 304);
    assert.equal(fresh.body.length, 0);
    assert.equal(fresh.headers.etag, etag);
    assert.equal(fresh.headers['cache-control'], 'public, no-cache');
    const stale = await send(path, { 'if-none-match': '"old"' });
    assert.equal(stale.status, 200);
    assert.deepEqual(stale.body, response.body);
  }
  json(await send('/api/products/2147483647'), 404);
  const signup = await send(
    '/api/signup',
    { 'content-type': 'application/json' },
    JSON.stringify({ name: 'Member', email: 'member@example.test', password: 'test-password' }),
  );
  json(signup, 201);
  assert.equal(signup.headers['cache-control'], 'no-store');
  const cookie = signup.headers['set-cookie'][0].split(';')[0];
  for (const path of ['/api/session', '/api/orders']) {
    const response = await send(path, { cookie });
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
  }
});

test('malformed, non-JSON and oversized requests return non-cacheable JSON errors', async (t) => {
  const send = await serve(t);
  const headers = { 'content-type': 'application/json' };
  const invalid = await send('/api/logout', headers, '{');
  assert.equal(json(invalid, 400).error, 'Invalid JSON.');
  json(await send('/api/logout', { 'content-type': 'text/plain' }, '{}'), 415);
  json(await send('/api/logout', headers, JSON.stringify({ text: 'x'.repeat(100000) })), 413);
});

test('same-origin HTTPS writes behind one trusted reverse proxy', async (t) => {
  const send = await serve(t, { trustProxy: true, secureCookies: true });
  const headers = {
    host: 'store.example.test',
    origin: 'https://store.example.test',
    'x-forwarded-proto': 'https',
    'content-type': 'application/json',
  };
  const logout = await send('/api/logout', headers, '{}');
  assert.equal(logout.status, 204);
  assert.match(logout.headers['set-cookie'][0], /Secure/);
  const other = { ...headers, origin: 'https://other.example.test' };
  json(await send('/api/logout', other, '{}'), 403);
  const direct = await serve(t);
  json(await direct('/api/logout', headers, '{}'), 403);
});

test('missing assets never inherit immutable caching or return the app shell', async (t) => {
  const send = await serve(t);
  for (const path of ['/assets/missing.js', '/media/missing.webp']) {
    const response = await send(path, { accept: 'text/html', 'accept-encoding': 'br' });
    assert.equal(response.status, 404);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['content-encoding'], undefined);
  }
});

const dist = join(import.meta.dirname, '../../frontend/dist');
if (existsSync(join(dist, 'index.html'))) {
  test('built SPA serves deep links and immutable Brotli and identity assets', async (t) => {
    const send = await serve(t);
    const page = await send('/game/23', { accept: 'text/html' });
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], 'no-cache');
    assert.deepEqual(page.body, readFileSync(join(dist, 'index.html')));
    const assets = readdirSync(join(dist, 'assets'));
    for (const extension of ['.js', '.css']) {
      const filename = assets.find((name) => name.endsWith(extension));
      assert.ok(filename, `No ${extension} asset in dist`);
      const path = '/assets/' + filename;
      const raw = await send(path, { 'accept-encoding': 'identity' });
      const compressed = await send(path, { 'accept-encoding': 'br' });
      for (const response of [raw, compressed]) {
        assert.equal(response.status, 200);
        assert.match(response.headers['cache-control'], /immutable/);
        assert.match(response.headers.vary, /Accept-Encoding/i);
      }
      assert.equal(raw.headers['content-encoding'], undefined);
      assert.equal(compressed.headers['content-encoding'], 'br');
      assert.deepEqual(brotliDecompressSync(compressed.body), raw.body);
    }
  });
}
