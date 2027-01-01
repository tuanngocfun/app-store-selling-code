import { mkdirSync, chownSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from './app.js';
import { configureStripe } from './stripe.js';

const env = process.env;
const hosted = Boolean(env.RENDER || env.RAILWAY_ENVIRONMENT_ID);
const port = Number(env.PORT || 5000);
const host = env.HOST || (hosted ? '0.0.0.0' : '127.0.0.1');
const volume = env.RAILWAY_VOLUME_MOUNT_PATH;
// A fresh Railway service can preview the store without provisioning a database.
// Once storage is connected, ALLOW_EPHEMERAL=false also guards against an accidental unmount.
const temporary = hosted && !env.DATABASE_URL && !volume;
const allowPreview = env.ALLOW_EPHEMERAL ?? (env.RAILWAY_ENVIRONMENT_ID ? 'true' : 'false');
const sqlitePath = volume ? join(volume, 'risen', 'store.sqlite') : env.SQLITE_PATH || '.local/risen.sqlite';
if (!env.DATABASE_URL) {
  if (temporary && allowPreview !== 'true') {
    throw new Error(
      'Set DATABASE_URL, mount a Railway volume, or explicitly enable ALLOW_EPHEMERAL=true for disposable demos.',
    );
  }
  if (temporary) console.warn('Temporary demo storage. Accounts and orders may disappear on restart.');
  mkdirSync(dirname(sqlitePath), { recursive: true, mode: 0o700 });
}

// Railway volumes are mounted as root. When started with RAILWAY_RUN_UID=0,
// grant only the app subdirectory to the image's node user before serving HTTP.
if (env.RAILWAY_ENVIRONMENT_ID && process.getuid?.() === 0) {
  if (volume && !env.DATABASE_URL) chownSync(dirname(sqlitePath), 1000, 1000);
  process.setgroups([]);
  process.setgid('node');
  process.setuid('node');
}

const { app, close } = await createApp({
  stripe: await configureStripe(env, { hosted, temporary, sqlitePath }),
  databaseUrl: env.DATABASE_URL,
  sqlitePath,
  temporary,
  adminEmail: env.ADMIN_EMAIL,
  adminPassword: env.ADMIN_PASSWORD,
  secureCookies: hosted || env.SECURE_COOKIES === 'true',
  trustProxy: hosted || env.TRUST_PROXY === 'true',
});
const server = app.listen(port, host, () =>
  console.log('Risen listening on http://' + host + ':' + server.address().port),
);
function shutdown() {
  server.close(async () => {
    await close();
  });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
