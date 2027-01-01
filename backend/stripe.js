import { randomUUID } from 'node:crypto';
import { signedIn } from './auth.js';
import { check } from './validation.js';
import { issueReceipt, quote, withCustomer } from './checkout.js';

// No SDK initialization or network traffic on the default demo path.
export async function configureStripe(env, { hosted, temporary, sqlitePath }) {
  const { STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: webhookSecret, STORE_ORIGIN: origin } = env;
  if (!key && !webhookSecret) return null;
  if (!/^sk_test_[A-Za-z0-9]+$/.test(key || '') || !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret || ''))
    throw new Error('Stripe requires a sandbox secret key and a webhook signing secret.');
  if (temporary || (!env.DATABASE_URL && (!sqlitePath || sqlitePath === ':memory:')))
    throw new Error('Stripe requires persistent storage. Attach a volume or configure PostgreSQL.');
  const url = URL.parse(origin || '');
  const local =
    !hosted && url?.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!url || (!local && url.protocol !== 'https:') || ![url.origin, url.origin + '/'].includes(origin))
    throw new Error('Set STORE_ORIGIN to the HTTPS origin of the storefront, without a path.');
  const { default: Stripe } = await import('stripe');
  return {
    client: new Stripe(key, { maxNetworkRetries: 1, timeout: 10000 }),
    webhookSecret,
    origin: url.origin,
  };
}

function parameters(row, origin) {
  const { items } = JSON.parse(row.snapshot);
  return {
    mode: 'payment',
    payment_method_types: ['card'],
    success_url: origin + '/cart/payment?stripe=success&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/cart/payment?stripe=cancelled',
    client_reference_id: row.id,
    metadata: { attempt_id: row.id, buyer_type: row.buyer_type },
    line_items: items.map((item) => ({
      quantity: 1,
      price_data: { currency: 'usd', unit_amount: item.priceCents, product_data: { name: item.title } },
    })),
    ...(row.buyer_type === 'business'
      ? {
          name_collection: { business: { enabled: true, optional: false } },
          billing_address_collection: 'required',
          customer_creation: 'always',
          invoice_creation: { enabled: true },
        }
      : { name_collection: { individual: { enabled: true } } }),
  };
}

async function stripeRequest(work) {
  try {
    return await work();
  } catch {
    // Provider errors may include request details. Do not expose those to the browser.
    check(false, 502, 'Stripe is temporarily unavailable. Please retry this checkout.');
  }
}

async function active(query, user) {
  const [row] = await query(
    "SELECT * FROM risen_stripe_checkouts WHERE user_id=$1 AND status IN ('pending','review')",
    [user],
  );
  return row;
}

function result(row) {
  return row.status === 'paid' ? { status: 'paid', orderId: row.order_id } : { status: row.status };
}

function matches(row, session) {
  return (
    session.id === row.session_id &&
    session.livemode === false &&
    session.mode === 'payment' &&
    session.client_reference_id === row.id &&
    session.currency === 'usd' &&
    session.amount_total === JSON.parse(row.snapshot).totalCents
  );
}

export function mountStripe(router, db, { client, origin, webhookSecret }) {
  const sessions = client.checkout.sessions;
  const starting = new Map();
  const retrieve = (id) => stripeRequest(() => sessions.retrieve(id));

  // Reserve a stable ID in the database first. Never wait on a network call inside a transaction.
  async function reserve(user, body) {
    const { buyerType, expectedTotalCents } = body;
    check(['individual', 'business'].includes(buyerType), 400, 'Choose personal or business billing.');
    check(Number.isSafeInteger(expectedTotalCents), 400, 'Review the total before checkout.');
    return withCustomer(db, user, async (query) => {
      const snapshot = await quote(query, db, user, body);
      check(snapshot.totalCents >= 50, 400, 'Stripe Checkout requires at least $0.50 USD.');
      const prior = await active(query, user);
      if (prior)
        return {
          row: prior,
          same: prior.buyer_type === buyerType && prior.snapshot === JSON.stringify(snapshot),
        };
      const [row] = await query(
        "INSERT INTO risen_stripe_checkouts(id,user_id,buyer_type,snapshot,status,created_at) VALUES($1,$2,$3,$4,'pending',$5) RETURNING *",
        [randomUUID(), user, buyerType, JSON.stringify(snapshot), Date.now()],
      );
      return { row, same: true };
    });
  }

  async function createSession(row) {
    const session = await stripeRequest(() =>
      sessions.create(parameters(row, origin), { idempotencyKey: row.id }),
    );
    check(
      /^cs_test_[A-Za-z0-9]+$/.test(session.id) && session.livemode === false,
      502,
      'Unexpected Stripe session.',
    );
    const [linked] = await db.query(
      "UPDATE risen_stripe_checkouts SET session_id=$1 WHERE id=$2 AND status='pending' AND (session_id IS NULL OR session_id=$1) RETURNING id",
      [session.id, row.id],
    );
    check(linked, 409, 'Checkout changed. Refresh the cart.');
    return session;
  }

  // Both the signed callback and the signed-in return page reconcile against Stripe's current
  // server-side session. Lock again after retrieval so concurrent retries can issue only one order.
  async function settle(row, session) {
    return withCustomer(db, row.user_id, async (query) => {
      const [current] = await query('SELECT * FROM risen_stripe_checkouts WHERE id=$1' + db.lock, [row.id]);
      if (current.status !== 'pending') return result(current);
      let status = 'pending',
        orderId = null;
      if (!matches(current, session)) status = 'review';
      else if (session.status === 'expired') status = 'expired';
      else if (session.status === 'complete' && session.payment_status === 'paid') {
        const snapshot = JSON.parse(current.snapshot);
        const owned = await query('SELECT product_id FROM risen_order_items WHERE user_id=$1', [row.user_id]);
        const ids = new Set(owned.map((item) => item.product_id));
        if (snapshot.items.some((item) => ids.has(item.productId))) status = 'review';
        else {
          const order = await issueReceipt(query, row.user_id, snapshot);
          status = 'paid';
          orderId = order.id;
        }
      }
      if (status === 'pending') return { status };
      const [updated] = await query(
        'UPDATE risen_stripe_checkouts SET status=$1,order_id=$2 WHERE id=$3 RETURNING *',
        [status, orderId, row.id],
      );
      return result(updated);
    });
  }

  router.post('/stripe/checkout', signedIn, async (req, res) => {
    // A stale, expired session may be replaced once. An open cart requires explicit cancellation.
    for (let pass = 0; pass < 2; pass++) {
      const { row, same } = await reserve(req.user.id, req.body || {});
      check(row.status === 'pending', 409, 'This payment needs review.');
      let session;
      if (row.session_id) session = await retrieve(row.session_id);
      else {
        check(same, 409, 'Close your previous checkout before changing the cart.');
        if (!starting.has(row.id))
          starting.set(
            row.id,
            createSession(row).finally(() => starting.delete(row.id)),
          );
        session = await starting.get(row.id);
        row.session_id = session.id;
      }
      if (session.status !== 'open' || !matches(row, session)) {
        const state = await settle(row, session);
        if (state.status === 'expired') continue;
        check(false, 409, 'The previous checkout is processing or already complete. Check your library.');
      }
      check(same, 409, 'Close your previous checkout before changing the cart.');
      const url = URL.parse(session.url || '');
      check(
        url?.origin === 'https://checkout.stripe.com' && !url.username && !url.password,
        502,
        'Invalid Stripe URL.',
      );
      return res.json({ url: session.url });
    }
    check(false, 409, 'Checkout expired. Please retry.');
  });

  router.get('/stripe/status/:id', signedIn, async (req, res) => {
    const [row] = await db.query('SELECT * FROM risen_stripe_checkouts WHERE session_id=$1 AND user_id=$2', [
      req.params.id,
      req.user.id,
    ]);
    check(row, 404, 'Checkout not found.');
    res.json(row.status === 'pending' ? await settle(row, await retrieve(row.session_id)) : result(row));
  });

  router.post('/stripe/cancel', signedIn, async (req, res) => {
    const row = await active(db.query, req.user.id);
    if (!row) return res.json({ status: 'expired' });
    if (row.status !== 'pending') return res.json(result(row));
    if (!row.session_id) {
      // A checkout URL is never returned until its session ID has been stored.
      const closed = await db.query(
        "UPDATE risen_stripe_checkouts SET status='expired' WHERE id=$1 AND session_id IS NULL AND status='pending' RETURNING id",
        [row.id],
      );
      check(closed.length, 409, 'Checkout changed. Please retry.');
      return res.json({ status: 'expired' });
    }
    let session = await retrieve(row.session_id);
    if (session.status === 'open' && matches(row, session)) {
      try {
        session = await sessions.expire(row.session_id);
      } catch {
        // Payment may have completed between viewing and expiring the session.
        session = await retrieve(row.session_id);
      }
    }
    res.json(await settle(row, session));
  });

  return async (req, res) => {
    let event;
    try {
      event = client.webhooks.constructEvent(req.body, req.get('Stripe-Signature'), webhookSecret);
    } catch {
      return res.status(400).json({ error: 'Invalid Stripe webhook.' });
    }
    check(event.livemode === false, 400, 'Expected a sandbox event.');
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
      const sessionId = event.data.object.id;
      const [row] = await db.query('SELECT * FROM risen_stripe_checkouts WHERE session_id=$1', [sessionId]);
      if (row?.status === 'pending') await settle(row, await retrieve(sessionId));
    }
    res.json({ received: true });
  };
}
