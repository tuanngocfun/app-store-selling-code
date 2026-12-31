import { hash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { mountAuth, signedIn, admin } from './auth.js';
import { openStore } from './store.js';
import { check, productId, productValidator, validId } from './validation.js';

function product(row) {
  check(row, 404, 'Game not found.');
  return { ...JSON.parse(row.details), id: row.id };
}

async function wishlist(query, id) {
  const rows = await query('SELECT product_id FROM risen_wishlist WHERE user_id = $1 ORDER BY product_id', [
    id,
  ]);
  return rows.map((row) => row.product_id);
}

async function orders(query, id) {
  const rows = await query(
    `SELECT o.id, o.created_at, i.product_id, i.title, i.price_cents, i.code
     FROM risen_orders o JOIN risen_order_items i ON i.order_id = o.id
     WHERE o.user_id = $1 ORDER BY o.id DESC, i.product_id`,
    [id],
  );
  const result = [];
  for (const row of rows) {
    if (result.at(-1)?.id !== row.id) {
      result.push({ id: row.id, createdAt: row.created_at, totalCents: 0, items: [] });
    }
    const order = result.at(-1);
    order.totalCents += row.price_cents;
    order.items.push({
      productId: row.product_id,
      title: row.title,
      priceCents: row.price_cents,
      code: row.code,
    });
  }
  return result;
}

function mountPublicCatalog(router, db, databaseUrl) {
  // SQLite has one writer in this process. A shared PostgreSQL catalog can change
  // on another instance, so re-read it before evaluating the browser's ETag.
  let cache = databaseUrl ? null : new Map();
  router.get(['/products', '/products/:id'], async (req, res) => {
    const id = req.params.id === undefined ? null : productId(req.params.id);
    const snapshot = cache;
    let entry = snapshot?.get(id);
    if (!entry) {
      const rows =
        id === null
          ? await db.query('SELECT * FROM risen_products ORDER BY id DESC')
          : await db.query('SELECT * FROM risen_products WHERE id = $1', [id]);
      const payload = id === null ? { products: rows.map(product) } : { product: product(rows[0]) };
      const body = Buffer.from(JSON.stringify(payload));
      entry = { body, etag: '"' + hash('sha256', body, 'base64url') + '"' };
      snapshot?.set(id, entry);
    }
    // Express sends an empty 304 for matching If-None-Match requests.
    res.set('Cache-Control', 'public, no-cache').set('ETag', entry.etag).type('json').send(entry.body);
  });
  return () => {
    // An in-flight read can only populate the old snapshot.
    if (cache) cache = new Map();
  };
}

function mountCatalogWrites(router, db, validate, invalidate) {
  router.post('/products', admin, async (req, res) => {
    const fields = validate(req.body || {});
    const product = await db.transaction(async (query) => {
      const [row] = await query(
        'UPDATE risen_catalog SET last_id = last_id + 1 WHERE id = 1 RETURNING last_id',
      );
      await query('INSERT INTO risen_products(id, details) VALUES($1, $2)', [
        row.last_id,
        JSON.stringify(fields),
      ]);
      return { id: row.last_id, ...fields };
    });
    invalidate();
    res.status(201).json({ product });
  });
  router.patch('/products/:id', admin, async (req, res) => {
    const id = productId(req.params.id);
    const updated = await db.transaction(async (query) => {
      const [row] = await query('SELECT * FROM risen_products WHERE id = $1' + db.lock, [id]);
      const fields = validate({ ...product(row), ...req.body });
      await query('UPDATE risen_products SET details = $1 WHERE id = $2', [JSON.stringify(fields), id]);
      return { id, ...fields };
    });
    invalidate();
    res.json({ product: updated });
  });
  router.delete('/products/:id', admin, async (req, res) => {
    const id = productId(req.params.id);
    const [row] = await db.query('DELETE FROM risen_products WHERE id = $1 RETURNING id', [id]);
    check(row, 404, 'Game not found.');
    invalidate();
    res.sendStatus(204);
  });
}

function mountLibrary(router, db) {
  // Serialize wishlist and checkout changes for one customer, even across PG connections.
  function change(userId, work) {
    return db.transaction(async (query) => {
      await query('SELECT id FROM risen_users WHERE id = $1' + db.lock, [userId]);
      return work(query);
    });
  }

  router.get('/orders', signedIn, async (req, res) => {
    res.json({ orders: await orders(db.query, req.user.id) });
  });
  router.put('/wishlist/:id', signedIn, async (req, res) => {
    const user = req.user.id;
    const id = productId(req.params.id);
    const ids = await change(user, async (query) => {
      const [row] = await query('SELECT id FROM risen_products WHERE id = $1' + db.share, [id]);
      check(row, 404, 'Game not found.');
      const [owned] = await query('SELECT 1 FROM risen_order_items WHERE user_id = $1 AND product_id = $2', [
        user,
        id,
      ]);
      check(!owned, 409, 'This game is already in your library.');
      await query('INSERT INTO risen_wishlist(user_id,product_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [
        user,
        id,
      ]);
      return wishlist(query, user);
    });
    res.json({ wishlist: ids });
  });
  router.delete('/wishlist/:id', signedIn, async (req, res) => {
    const user = req.user.id;
    const id = productId(req.params.id);
    const ids = await change(user, async (query) => {
      await query('DELETE FROM risen_wishlist WHERE user_id = $1 AND product_id = $2', [user, id]);
      return wishlist(query, user);
    });
    res.json({ wishlist: ids });
  });
  router.post('/checkout', signedIn, async (req, res) => {
    const { productIds, expectedTotalCents } = req.body || {};
    check(
      Array.isArray(productIds) &&
        productIds.length > 0 &&
        productIds.length <= 50 &&
        productIds.every(validId) &&
        new Set(productIds).size === productIds.length,
      400,
      'Choose between 1 and 50 distinct games.',
    );
    const user = req.user.id;
    const order = await change(user, async (query) => {
      const marks = productIds.map((_, i) => '$' + (i + 1)).join(',');
      const products = await query(
        `SELECT * FROM risen_products WHERE id IN (${marks}) ORDER BY id` + db.share,
        productIds,
      );
      check(products.length === productIds.length, 409, 'A game is no longer available. Refresh your cart.');
      const items = products.map(product).map(({ id, title, priceCents }) => ({
        productId: id,
        title,
        priceCents,
        code: 'DEMO-' + randomBytes(10).toString('hex').toUpperCase(),
      }));
      const totalCents = items.reduce((sum, item) => sum + item.priceCents, 0);
      check(
        expectedTotalCents === undefined || expectedTotalCents === totalCents,
        409,
        'Prices have changed. Refresh your cart to review the total.',
      );
      const createdAt = new Date().toISOString();
      const [{ id }] = await query(
        'INSERT INTO risen_orders(user_id, created_at) VALUES($1,$2) RETURNING id',
        [user, createdAt],
      );

      // Batch line items in one round trip. The ownership constraint rejects duplicates
      // and the transaction rolls back the entire order if any item is already owned.
      const params = [id, user];
      const values = items.map((item) => {
        const fields = [item.productId, item.title, item.priceCents, item.code];
        return '($1,$2,' + fields.map((value) => '$' + params.push(value)).join(',') + ')';
      });
      const inserted = await query(
        `INSERT INTO risen_order_items(order_id,user_id,product_id,title,price_cents,code)
         VALUES ${values.join(',')} ON CONFLICT(user_id,product_id) DO NOTHING RETURNING product_id`,
        params,
      );
      check(inserted.length === items.length, 409, 'Your library already contains a game in this cart.');
      await query(
        `DELETE FROM risen_wishlist WHERE user_id = $${productIds.length + 1} AND product_id IN (${marks})`,
        [...productIds, user],
      );
      return { id, createdAt, items, totalCents };
    });
    res.status(201).json({ order });
  });
}

export async function createApi({
  catalog,
  databaseUrl,
  sqlitePath = ':memory:',
  adminEmail,
  adminPassword,
  secureCookies = false,
  temporary = false,
}) {
  // Temporary databases can reuse numeric account IDs after redeploys.
  // Give their browser storage a fresh namespace on every server start.
  const scope = temporary ? { demo: randomBytes(8).toString('hex') } : {};
  const validate = productValidator(catalog);
  const db = await openStore(databaseUrl, sqlitePath, catalog);
  const router = Router();
  const invalidate = mountPublicCatalog(router, db, databaseUrl);
  try {
    await mountAuth(router, db, { adminEmail, adminPassword, secureCookies }, async (user) => {
      if (!user) return { ...scope, user: null, wishlist: [], orders: [] };
      const [ids, receipts] = await Promise.all([wishlist(db.query, user.id), orders(db.query, user.id)]);
      return { ...scope, user, wishlist: ids, orders: receipts };
    });
    mountCatalogWrites(router, db, validate, invalidate);
    mountLibrary(router, db);
    return { router, close: db.close };
  } catch (error) {
    await db.close();
    throw error;
  }
}
