import { randomBytes } from 'node:crypto';
import { check, validId } from './validation.js';

// All writers that affect a customer's library acquire this lock first.
export function withCustomer(db, user, work) {
  return db.transaction(async (query) => {
    await query('SELECT id FROM risen_users WHERE id = $1' + db.lock, [user]);
    return work(query);
  });
}

const placeholders = (items) => items.map((_, i) => '$' + (i + 1)).join(',');

export async function quote(query, db, user, { productIds, expectedTotalCents } = {}) {
  check(
    Array.isArray(productIds) &&
      productIds.length > 0 &&
      productIds.length <= 50 &&
      productIds.every(validId) &&
      new Set(productIds).size === productIds.length,
    400,
    'Choose between 1 and 50 distinct games.',
  );
  const marks = placeholders(productIds);
  const products = await query(
    'SELECT * FROM risen_products WHERE id IN (' + marks + ') ORDER BY id' + db.share,
    productIds,
  );
  check(products.length === productIds.length, 409, 'A game is no longer available. Refresh your cart.');
  const items = products.map(({ id, details }) => {
    const { title, priceCents } = JSON.parse(details);
    return { productId: id, title, priceCents };
  });
  const totalCents = items.reduce((sum, item) => sum + item.priceCents, 0);
  check(
    expectedTotalCents === undefined || expectedTotalCents === totalCents,
    409,
    'Prices have changed. Refresh your cart to review the total.',
  );
  const [owned] = await query(
    'SELECT 1 FROM risen_order_items WHERE user_id = $' +
      (items.length + 1) +
      ' AND product_id IN (' +
      marks +
      ')',
    [...productIds, user],
  );
  check(!owned, 409, 'Your library already contains a game in this cart.');
  return { items, totalCents };
}

// Both payment paths use the same transaction and issue sample codes only.
export async function issueReceipt(query, user, snapshot) {
  const { totalCents } = snapshot;
  const items = snapshot.items.map((item) => ({
    ...item,
    code: 'DEMO-' + randomBytes(10).toString('hex').toUpperCase(),
  }));
  const productIds = items.map((item) => item.productId);
  const marks = placeholders(productIds);
  const createdAt = new Date().toISOString();
  const [{ id }] = await query('INSERT INTO risen_orders(user_id, created_at) VALUES($1,$2) RETURNING id', [
    user,
    createdAt,
  ]);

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
}
