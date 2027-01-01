// This schema is independent of the original rsn_* tables and student SQL dumps.
// Both engines use the same DML. Only identity columns and writer locks differ.
async function openConnection(databaseUrl, sqlitePath) {
  if (databaseUrl) {
    const { Pool } = await import('pg');
    const pool = new Pool({
      connectionString: databaseUrl,
      max: 3,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000,
    });
    pool.on('error', (error) => console.error('Idle PostgreSQL connection closed', error.code));
    const query = (client) => async (sql, params) => (await client.query(sql, params)).rows;
    return {
      query: query(pool),
      async transaction(work) {
        const client = await pool.connect();
        try {
          return await transact(query(client), work, 'BEGIN');
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
      identity: 'SERIAL PRIMARY KEY',
      lock: ' FOR UPDATE',
      share: ' FOR SHARE',
    };
  }

  const { DatabaseSync } = await import('node:sqlite');
  const sqlite = new DatabaseSync(sqlitePath);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const query = (sql, params = []) => {
    const bindings = Object.fromEntries(params.map((value, i) => ['$' + (i + 1), value]));
    return sqlite.prepare(sql).all(bindings);
  };

  // Don't let another request join a transaction across an await on the one connection.
  let pending = Promise.resolve();
  function enqueue(work) {
    const result = pending.then(work);
    pending = result.catch(() => {});
    return result;
  }
  return {
    query: (sql, params) => enqueue(() => query(sql, params)),
    transaction: (work) => enqueue(() => transact(query, work, 'BEGIN IMMEDIATE')),
    close: () => enqueue(() => sqlite.close()),
    identity: 'INTEGER PRIMARY KEY AUTOINCREMENT',
    lock: '',
    share: '',
  };
}

async function transact(query, work, begin) {
  await query(begin);
  try {
    const result = await work(query);
    await query('COMMIT');
    return result;
  } catch (error) {
    await query('ROLLBACK');
    throw error;
  }
}

export async function openStore(databaseUrl, sqlitePath, catalog) {
  const db = await openConnection(databaseUrl, sqlitePath);
  const { identity } = db;
  try {
    await db.transaction(async (query) => {
      await query(`CREATE TABLE IF NOT EXISTS risen_users (
        id ${identity}, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0
      )`);
      await query(`CREATE TABLE IF NOT EXISTS risen_sessions (
        digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES risen_users(id) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL
      )`);
      await query('CREATE INDEX IF NOT EXISTS risen_session_expiry ON risen_sessions(expires_at)');
      await query(
        'CREATE TABLE IF NOT EXISTS risen_catalog (id INTEGER PRIMARY KEY, last_id INTEGER NOT NULL)',
      );
      await query(
        'CREATE TABLE IF NOT EXISTS risen_products (id INTEGER PRIMARY KEY, details TEXT NOT NULL)',
      );
      await query(`CREATE TABLE IF NOT EXISTS risen_wishlist (
        user_id INTEGER NOT NULL REFERENCES risen_users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES risen_products(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id, product_id)
      )`);
      await query(`CREATE TABLE IF NOT EXISTS risen_orders (
        id ${identity}, user_id INTEGER NOT NULL REFERENCES risen_users(id), created_at TEXT NOT NULL
      )`);
      await query('CREATE INDEX IF NOT EXISTS risen_user_orders ON risen_orders(user_id, id)');
      // Product IDs are never reused. Receipts and codes survive catalogue edits/deletion.
      await query(`CREATE TABLE IF NOT EXISTS risen_order_items (
        order_id INTEGER NOT NULL REFERENCES risen_orders(id),
        user_id INTEGER NOT NULL REFERENCES risen_users(id), product_id INTEGER NOT NULL,
        title TEXT NOT NULL, price_cents INTEGER NOT NULL, code TEXT UNIQUE NOT NULL,
        PRIMARY KEY(user_id, product_id)
      )`);
      await query('CREATE INDEX IF NOT EXISTS risen_receipt ON risen_order_items(order_id)');

      // Separate from orders so a failed or cancelled payment never creates a receipt.
      await query(`CREATE TABLE IF NOT EXISTS risen_stripe_checkouts (
        id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES risen_users(id),
        buyer_type TEXT NOT NULL, snapshot TEXT NOT NULL, status TEXT NOT NULL,
        created_at BIGINT NOT NULL, session_id TEXT UNIQUE, order_id INTEGER UNIQUE REFERENCES risen_orders(id)
      )`);
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS risen_active_checkout
        ON risen_stripe_checkouts(user_id) WHERE status IN ('pending','review')`);

      // The counter doubles as a marker. An intentionally empty store stays empty.
      const inserted = await query(
        'INSERT INTO risen_catalog(id, last_id) VALUES(1, $1) ON CONFLICT(id) DO NOTHING RETURNING id',
        [Math.max(0, ...catalog.map((product) => product.id))],
      );
      if (inserted.length) {
        for (const { id, ...details } of catalog) {
          await query('INSERT INTO risen_products(id, details) VALUES($1, $2)', [
            id,
            JSON.stringify(details),
          ]);
        }
      }
    });
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
