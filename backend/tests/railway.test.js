import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chownSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

async function launch(cwd, settings, check) {
  const child = spawn(process.execPath, [join(import.meta.dirname, '../server.js')], {
    cwd,
    ...(process.getuid?.() === 0 ? { uid: 1000, gid: 1000 } : {}),
    env: { RAILWAY_ENVIRONMENT_ID: 'test', HOST: '127.0.0.1', PORT: '0', ...settings },
  });
  const finished = once(child, 'exit');
  let stderr = '';
  child.stderr.on('data', (data) => (stderr += data));
  try {
    let output = '';
    for await (const data of child.stdout) {
      output += data;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\n/);
      if (match) {
        assert.ok(check, 'Storage required but the server started');
        await check(match[0].trim());
        return;
      }
    }
    const [code] = await finished;
    assert.ok(!check, stderr);
    assert.notEqual(code, 0);
    assert.match(stderr, /mount a Railway volume/);
  } finally {
    if (child.exitCode === null) child.kill();
    await finished;
  }
}

test(
  'Railway runs a labeled preview, honors required storage and reopens a mounted database',
  { timeout: 15000 },
  async (t) => {
    const cwd = mkdtempSync(join(import.meta.dirname, 'db-'));
    if (process.getuid?.() === 0) chownSync(cwd, 1000, 1000);
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    await launch(cwd, {}, async (url) => {
      assert.equal((await fetch(url + '/healthz')).status, 200);
      assert.match((await (await fetch(url + '/api/session')).json()).demo, /^[a-f0-9]{16}$/);
    });
    const strict = { ALLOW_EPHEMERAL: 'false' };
    await launch(cwd, strict);
    const mount = { ...strict, RAILWAY_VOLUME_MOUNT_PATH: join(cwd, 'state') };
    const credentials = { name: 'Student', email: 'guest@example.test', password: 'test-local-only' };
    for (const action of ['signup', 'signin']) {
      await launch(cwd, mount, async (url) => {
        const response = await fetch(url + '/api/' + action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials),
        });
        assert.ok(response.ok);
        const session = await response.json();
        assert.equal(session.demo, undefined);
        assert.equal(session.user.name, credentials.name);
      });
      assert.ok(existsSync(join(cwd, 'state/risen/store.sqlite')));
    }
  },
);
