# Reviewing Stripe Checkout

This branch adds one-time USD card payments in a Stripe sandbox for one store. The public Railway demo stays on `main`. The payment code rejects live keys and issues only sample game codes.

| Buyer | Details requested on Stripe’s page | Result after a verified test payment |
| --- | --- | --- |
| [Personal](preview/stripe-personal.png) | Individual name and test payment details | A receipt in **My library** |
| [Business](preview/stripe-business.png) | Company name, billing address and test payment details | The same library receipt, plus a request for Stripe to create a customer and a paid invoice |

The store uses Stripe’s [name collection](https://docs.stripe.com/payments/checkout/name-collection) and [post-payment invoices](https://docs.stripe.com/receipts). Either option adds one copy of each game to the signed-in account. Business billing does not issue team licenses. The integration omits multi-seller payouts, subscriptions, tax ID collection, automatic tax and refunds. It supports Stripe’s standard `checkout.stripe.com` host only.

## Run the checks without a Stripe account

Use Node.js 24 and pnpm 11.18.0. Start in a fresh checkout of `review/stripe-checkout`. Leave both Stripe secrets unset.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
CHROME_PATH=/path/to/chromium pnpm test:browser
CHROME_PATH=/path/to/chromium pnpm test:stripe
```

The server tests use SQLite by default. To exercise the PostgreSQL paths, set `TEST_DATABASE_URL` to a dedicated test database and rerun `pnpm test`. The payment tests simulate Stripe’s API and use the Stripe SDK to sign test events. The browser suite runs the built UI and local API with a simulated provider. These checks cannot confirm that Stripe accepts the parameters or generates an invoice.

## Try a Stripe sandbox locally

Use a private development environment, a dedicated sandbox and fictitious details throughout. Keep credentials out of Git, browser code, logs and screenshots.

1. Build the app as above. In another terminal, sign in with the [Stripe CLI](https://docs.stripe.com/stripe-cli) and keep the [event listener](https://docs.stripe.com/cli/listen) running.

   ```sh
   stripe login
   stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded \
     --forward-to http://127.0.0.1:5000/api/stripe/webhook
   ```

2. Use a private, ignored `.env` file in the repository root. Start from [the example](../.env.example). Set the values below and leave `DATABASE_URL` unset to use a separate SQLite file. The listener and API key must belong to the same sandbox.

   | Variable | Local value |
   | --- | --- |
   | `SQLITE_PATH` | `.local/stripe-test.sqlite` |
   | `STORE_ORIGIN` | `http://127.0.0.1:5000` |
   | `STRIPE_SECRET_KEY` | The sandbox [secret key](https://docs.stripe.com/keys) beginning with `sk_test_` |
   | `STRIPE_WEBHOOK_SECRET` | The `whsec_` signing secret printed by this CLI listener |

3. Run `pnpm start`. Open [the store](http://127.0.0.1:5000) with the same hostname and port as `STORE_ORIGIN`. Sign in to a new test account and review a cart worth at least $0.50.
4. Select **Personal** and **Continue to Stripe**. Use [Stripe test card details](https://docs.stripe.com/testing). Confirm one payment in the sandbox and one receipt in **My library**.
5. Choose another game and repeat with **Business**. Enter a fictitious company and address. Check the customer and invoice in the Stripe sandbox separately from the store receipt.
6. Try a declined test card and leave Checkout without paying. Verify the library is unchanged. Resume with the same cart and buyer type, or use **Close open checkout** before changing them.

To restore demo checkout, close outstanding sessions, stop the listener and the server, unset both Stripe secrets, and restart with your demo database. A partial secret configuration stops startup. When Stripe is enabled, the API disables the demo order endpoint.

## How the store verifies orders

[Checkout](../backend/checkout.js) recalculates the total from catalog prices. [The Stripe integration](../backend/stripe.js) saves that quote and the buyer type in `risen_stripe_checkouts` before calling Stripe. A retry uses the attempt ID as the [idempotency key](https://docs.stripe.com/api/idempotent_requests). Each customer can have one pending attempt or one attempt awaiting review.

| Request | What it does |
| --- | --- |
| `POST /api/stripe/checkout` | Starts or resumes a session for the signed-in buyer and returns a hosted checkout URL. |
| `POST /api/stripe/webhook` | Checks the [webhook signature](https://docs.stripe.com/webhooks/signature) against the raw request body. A matching event triggers a server-side lookup. |
| `GET /api/stripe/status/:id` | Rechecks the signed-in customer’s own pending session, including after a redirect. |
| `POST /api/stripe/cancel` | Closes an open session or checks whether payment completed first. |

Before issuing a receipt, the server retrieves the session from Stripe and compares its ID, reference, mode, sandbox flag, currency and amount with the saved attempt. Only a complete, paid session can create an order. Both [confirmation paths](https://docs.stripe.com/checkout/fulfillment) use the same transaction logic so concurrent requests cannot create two receipts. A success URL alone cannot grant a game.

A pending order may still complete. Check the library and sandbox before retrying. A mismatched session or duplicate ownership moves the attempt to `review` and blocks new payments for that account. Compare the saved attempt and the sandbox session before taking further action. This branch has no operator interface to resolve such cases.

## Hosted testing

Use an isolated environment with [persistent storage](deployment.md#keep-accounts-and-orders). Railway requires a volume or PostgreSQL for this checkout. Set `STORE_ORIGIN` to the exact HTTPS origin without a path. Register a [snapshot webhook](https://docs.stripe.com/webhooks) for the same two events at `/api/stripe/webhook` on that origin. Use that endpoint’s own signing secret in place of the local listener secret. After a test payment, resend its completed event to the registered endpoint and check that the order count stays the same. Keep the production demo separate.
