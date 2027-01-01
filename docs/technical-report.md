# Risen Gaming technical report

**January 1, 2027** · [Application baseline 84d7741](https://github.com/tuanngocfun/app-store-selling-code/tree/84d7741fcaeb3c779d605760857e23c3ae8097c2) · [Changelog](../changelog/README.md) · [Archived requirements](../changelog/Group10_-_Report.pdf)

## What a customer can do today

[Open the store](https://app-store-selling-code-production.up.railway.app/), switch between English and Vietnamese, search for a game, save it and complete a demo order. The same deployment serves the storefront and its API. A fresh database starts with 14 games.

**The deployed store is a student demonstration.** It issues sample codes with a `DEMO-` prefix. It collects no card details and grants no game licenses. The public deployment reported temporary storage during this review. A restart or deployment can erase accounts, wishlists, orders and catalog edits.

![The store home page with a featured title and staff picks](preview/desktop.webp)

[Phone layout](preview/mobile.webp) · [Search and cart walkthrough](preview/store.gif)

## From the 2023 requirements to the current store

Group 10’s March 1, 2023 specification describes six use cases on printed pages 13–18 (PDF pages 15–20). The table maps each one to a visible outcome and a way to check it.

| Original use case | Current behavior | How to check |
| --- | --- | --- |
| Login | Customers sign in with email and password. Administrators use a separately configured account. | Sign out and back in, then open **My library**. |
| Account registration | A new user supplies a display name, email and password. The browser merges a guest cart after sign-in. | Add a game before creating an account and check the review page. |
| Edit profile | Self-service profile editing is still missing. Account settings and password recovery need separate work. | The account page shows the library and order history. |
| Add product | An administrator can preview and publish a listing with a price and cover. | In a local test store, sign in at `/admin`, create a game and search for its title. |
| Edit product | Administrators can update or remove listings. Existing receipts retain the original title and price. | Change a test listing after ordering and reopen the earlier receipt. |
| Purchase product | The API checks the cart, creates a demo receipt and adds one library entry per title. | Select **Place demo order**, then open the receipt in **My library**. |

The specification described separate name and age fields, a release date and wallet payments. The current store uses a display name, omits the release date and simulates payment.

The rebuild also added price and genre filters, screenshot navigation, four recently viewed titles, cart undo, wishlist transfers and an admin preview. Browser storage holds the cart, recent history and language choice. The database holds accounts, sessions, the catalog, wishlists and receipts. A cart stays with its browser, so customers should use a wishlist to revisit games on a different device.

## How the system works

The [2023 implementation](https://github.com/tuanngocfun/app-store-selling-code/tree/ac4d0770684c8bb2961c861fe3af3b721bcc3505) used Create React App and Express 4. Railway's original build inspected a repository root containing two nested applications and could not select a build. The [root Dockerfile](../Dockerfile) now gives the builder a single entry point.

1. **Build.** A pnpm workspace installs the locked dependency versions. Vite builds the React 19 UI. The build prepares responsive images and compresses JavaScript and CSS with Brotli.
2. **Serve.** One Node.js 24 process runs Express 5, serves the UI, handles direct game links and routes `/api` requests. The public URL uses HTTPS. Railway forwards traffic to the port assigned to the service.
3. **Store.** SQLite runs in the same process for a single replica. PostgreSQL uses a pool of up to three connections. The first start seeds separate `risen_*` tables. The migration preserved catalog IDs and old product links. It imported no legacy customer records, credentials, orders or keys.

### How a demo order becomes a receipt

The [client](../frontend/src/Account.jsx) sends product IDs and the displayed total to [the API](../backend/api.js). The server reads the catalog again, checks availability and calculates the price in integer cents. If the displayed total has changed, the buyer must review the cart again.

The [storage layer](../backend/store.js) commits the order, its items and wishlist cleanup together. A unique customer and product pair prevents duplicate ownership. A failed batch rolls back the order. A stored copy of each title and price keeps receipts readable after an administrator changes the listing.

[Authentication](../backend/auth.js) uses salted scrypt password hashes, a server-side session record and an HTTP-only cookie. The server checks the administrator role on catalog writes. The public catalog supports conditional requests. The SQLite process invalidates its cached responses after an edit, while PostgreSQL reads the shared catalog before responding. Private session and order responses use `no-store`.

## Measurements and verification

### Mobile images

The build produced 182 smaller variants from 70 source WebPs. The table compares the sizes of the catalog images requested on first load with the full-size originals for the same artwork.

| Page | Original WebPs | Responsive WebPs | Reduction |
| --- | ---: | ---: | ---: |
| Home | 347,994 bytes | 130,204 bytes | 62.6% |
| [The Witcher 3](https://app-store-selling-code-production.up.railway.app/game/18) | 664,850 bytes | 128,886 bytes | 80.6% |

These measurements used fresh Chromium 161 pages at 390 × 844 CSS pixels and 2× device scale. After network idle, we counted each requested media URL once and each corresponding original once. On the product page the browser used two widths of one banner. These figures exclude fonts, scripts, headers and later interaction. They measure image payload only. Railway charges depend on usage across the service.

### Repository size

The [cleanup](https://github.com/tuanngocfun/app-store-selling-code/commit/84d7741) reduced tracked content from 140 files (18,224,936 bytes) to 121 files (5,177,638 bytes), a 71.6% drop. Those figures describe the cleanup commit before the PDF returned under `changelog/`. The public archive PDF adds 1,961,467 bytes to a checkout. [Docker's input rules](../.dockerignore) exclude it and the documentation from the application build. The original Git history remains intact.

### Checks run for this report

| Check | Observed result |
| --- | --- |
| Local installation and production build | The frozen lockfile installed with pnpm 11.18.0 and Node 24.24.0. The production build completed. |
| Server suite | All 10 checks passed in each run. The second run used PostgreSQL 16 for the three API tests. HTTP and deployment tests still used SQLite. |
| Browser workflows | Chromium completed guest cart, registration, order, library, wishlist, search and language checks. The admin workflow covered filters, preview, creation, mobile editing and deletion. |
| Storage restart | The local Railway simulation signed in again after restarting with mounted storage. Required-storage mode rejected a missing mount. |
| Public deployment | The home page, a direct game link, health check, session endpoint and 14-game catalog returned HTTP 200. The guest session indicated temporary storage. |

To repeat the local checks, follow [the setup instructions](../README.md#run-locally), build, then run `pnpm test` and `CHROME_PATH=/path/to/chromium pnpm test:browser`. Supply `TEST_DATABASE_URL` only for a dedicated test database. The public checks were read-only. They do not establish persistent storage, payment settlement or capacity under load.

## Payment proposal and release decisions

Stripe Checkout is isolated on [the payment review branch](https://github.com/tuanngocfun/app-store-selling-code/tree/review/stripe-checkout). The design covers one store accepting one-time payments from individuals or businesses. A business buyer can supply billing details for a test invoice. The seller remains the same. Multiple sellers, payouts, subscriptions and live charges are outside the proposal.

Enabling Stripe Checkout on the branch requires a Stripe sandbox and persistent storage. It stores a snapshot of the order total and items. A signed webhook or a signed-in customer returning to the store can trigger verification. Both paths retrieve the Checkout Session from Stripe and check the reference, payment mode, total, currency and paid status. A matching, completed test payment yields one receipt even if both paths run at once. The [Stripe fulfillment guide](https://docs.stripe.com/checkout/fulfillment) explains why the return URL alone cannot confirm payment.

The payment tests used simulated Checkout API responses and Stripe's real webhook signature helpers. They covered individual and business carts, duplicate notifications, a lost response, unpaid sessions, cancellation and mismatched totals. They ran against SQLite and PostgreSQL. No payment or invoice was created with Stripe.

## Release checklist

1. Configure [durable storage](deployment.md#keep-accounts-and-orders), test backup restoration and confirm that existing demo records can be discarded. Attaching a volume starts a separate store.
2. Test the payment branch in an isolated Stripe sandbox. Confirm a personal checkout, a business invoice, cancellations, duplicate notifications and a failed payment against the provider dashboard.
3. Establish distribution rights for the [artwork](media.md) and game licenses, implement actual license delivery and refunds, and define support and reconciliation procedures. The proposed integration rejects live credentials.

Future changes to checkout, storage or deployment should update the [changelog](../changelog/README.md), the matching use case and the verification results together.
