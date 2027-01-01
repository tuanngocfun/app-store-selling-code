import express from 'express';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import catalog from './catalog.json' with { type: 'json' };
import { createApi } from './api.js';

export async function createApp(options = {}) {
  const app = express();
  const dist = join(import.meta.dirname, '../frontend/dist');
  const api = await createApi({ ...options, catalog });
  app.disable('x-powered-by');
  if (options.trustProxy) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data: https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    next();
  });
  // Stripe signs the original bytes. Only this endpoint bypasses the browser-origin middleware.
  if (api.webhook) {
    app.post(
      '/api/stripe/webhook',
      (_req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
      },
      express.raw({ type: 'application/json', limit: '256kb' }),
      api.webhook,
    );
  }
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (!['GET', 'HEAD'].includes(req.method)) {
        const origin = req.get('Origin');
        if (
          (origin && origin !== req.protocol + '://' + req.get('Host')) ||
          req.get('Sec-Fetch-Site') === 'cross-site'
        ) {
          return res.status(403).json({ error: 'Use the store origin.' });
        }
        if (
          (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) &&
          !req.is('application/json')
        ) {
          return res.status(415).json({ error: 'Send JSON.' });
        }
      }
      next();
    },
    express.json({ limit: '96kb' }),
    api.router,
    (_req, res) => {
      res.status(404).json({ error: 'API route not found.' });
    },
  );

  // Vite hashes asset names. Serve precompressed files with no request-time CPU cost.
  app.use('/assets', (req, res, next) => {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (!/^\/[\w.-]+\.(js|css)$/.test(req.path)) return next();
    res.vary('Accept-Encoding');
    if (req.acceptsEncodings('br', 'identity') === 'br') {
      const file = 'assets' + req.path + '.br';
      if (existsSync(join(dist, file)))
        return res
          .type(req.path.endsWith('.js') ? 'js' : 'css')
          .set('Content-Encoding', 'br')
          .sendFile(file, { root: dist });
    }
    next();
  });
  app.use('/media', express.static(join(dist, 'media'), { maxAge: '1d', fallthrough: false }));
  app.use(express.static(dist, { index: false }));
  app.get('/{*path}', (req, res) => {
    if (!req.accepts('html') || req.path.startsWith('/assets/') || /\.[^/]+$/.test(req.path))
      return res.set('Cache-Control', 'no-store').sendStatus(404);
    res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: dist });
  });
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.removeHeader('Content-Encoding');
    res.set('Cache-Control', 'no-store');
    const status = error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status >= 500) console.error('Request failed', error.code || status);
    res.status(status).json({
      error:
        status >= 500
          ? 'Service unavailable. Try again shortly.'
          : error.type === 'entity.parse.failed'
            ? 'Invalid JSON.'
            : error.code === 'ENOENT'
              ? 'File not found.'
              : error.message,
    });
  });
  return { app, close: api.close };
}
