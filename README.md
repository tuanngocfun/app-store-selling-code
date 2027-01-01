# Risen Gaming

> [!IMPORTANT]
> This branch contains [Stripe sandbox checkout](docs/stripe.md) for personal and business purchases. The live store uses demo checkout. Leave both Stripe secrets unset to run the demo locally.

**[Open the live store](https://app-store-selling-code-production.up.railway.app/)** · [Mobile preview](docs/preview/mobile.webp) · [Watch the walkthrough](docs/preview/store.gif) · [Run locally](#run-locally) · [Technical report](docs/technical-report.md) · [Changelog](changelog/README.md)

Risen Gaming is a student-built PC game store in English and Vietnamese. Browse 14 games, compare screenshots, save a wishlist and try checkout from a phone or desktop.

> [!NOTE]
> The public demo uses temporary storage. Accounts, orders and catalog edits may disappear after a restart or redeploy. Use test details and a unique password. Prices are examples in USD. Checkout creates a sample receipt and demo codes without collecting payment or issuing game licenses.

[![Risen Gaming home page with a featured game and staff picks](docs/preview/desktop.webp)](https://app-store-selling-code-production.up.railway.app/)

## Try a demo order

1. Search for **Witcher** or open [The Witcher 3: Wild Hunt](https://app-store-selling-code-production.up.railway.app/game/18) directly.
2. Choose **Add to cart** → **View cart**. Try removing the game and selecting **Undo**.
3. Choose **Sign in to check out** → **Create account**. Your guest cart follows you into checkout.
4. Review the total, select **Place demo order**, then open **My library** to find the receipt and sample code.

You can also filter by genre or price, switch languages, revisit recently viewed games and move saved games into the cart. Administrators can search, sort and edit listings with a live preview.

## Run locally

Install **Node.js 24** and **pnpm 11.18.0**. If you already have a checkout, skip the first two commands and run the rest from the repository root.

```sh
git clone --depth 1 --branch review/stripe-checkout https://github.com/tuanngocfun/app-store-selling-code.git
cd app-store-selling-code
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open [the local store](http://127.0.0.1:5000). The first start creates `.local/risen.sqlite` and seeds the catalog from [backend/catalog.json](backend/catalog.json). Later starts reuse the database. No SQL import is required.

If you connect over SSH, forward port `5000` in your IDE. The server listens on loopback by default. Other users on the same host may still reach it, so use test accounts.

### Configuration

For local overrides, copy [`.env.example`](.env.example) to `.env` and restart the server. Keep secrets out of Git.

| Setting | Behavior |
| --- | --- |
| `HOST`, `PORT` | Default to `127.0.0.1` and `5000` locally. The container listens on all interfaces using the platform port. |
| `SQLITE_PATH` | Changes the SQLite file location. A mounted Railway volume takes precedence. |
| `DATABASE_URL` | Selects PostgreSQL instead of SQLite. Use a dedicated database with permission to create tables and your provider's TLS settings. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Set both to provision an administrator. Use an email separate from customer accounts and a unique password of 12–128 characters. |
| `TRUST_PROXY`, `SECURE_COOKIES` | Set both to `true` only behind a single trusted HTTPS proxy. Railway and Render enable these automatically. |

To try the editor, configure the admin account, restart and sign in at [the local admin page](http://127.0.0.1:5000/admin). Changing the configured password and restarting rotates the credentials. Removing both settings and restarting disables admin access. Product images can use bundled catalog paths or HTTPS URLs you control.

## Develop and test

For live development, stop `pnpm start`, then run `pnpm dev` and `pnpm dev:ui` in separate terminals. Open the URL printed by Vite. Its proxy expects the API on port `5000`.

| Command | Purpose |
| --- | --- |
| `pnpm build` | Generate responsive WebP images and Brotli-compressed CSS and JavaScript in `frontend/dist`. |
| `pnpm test` | Test sessions, checkout, catalog edits, caching and Railway startup. Build first to include the static bundle test. |
| `TEST_DATABASE_URL=… pnpm test` | Run the API tests in temporary schemas on a dedicated PostgreSQL test database. |
| `CHROME_PATH=/path/to/chromium pnpm test:browser` | Run shopper and admin flows against the built app with disposable databases. |
| `CHROME_PATH=/path/to/chromium pnpm test:stripe` | Check personal and business billing with a simulated Stripe provider. |
| `CHROME_PATH=/path/to/chromium pnpm preview` | Regenerate the desktop, mobile and GIF previews in `docs/preview`. |
| `pnpm media` | Rebuild the artwork using the [source requirements](docs/media.md). |

## Deployment

The [Dockerfile](Dockerfile) builds the React storefront and packages it with the Express API. A single Node.js process serves both on the same domain. The [Railway configuration](railway.json) uses one replica and checks [`/healthz`](https://app-store-selling-code-production.up.railway.app/healthz).

- [Deploy on Railway](docs/deployment.md#railway) from the repository root. The public HTTPS URL needs no port suffix. If prompted for a target port, use the one in the latest deploy log.
- [Keep accounts and orders](docs/deployment.md#keep-accounts-and-orders) by mounting a volume at `/state` for SQLite or setting `DATABASE_URL` for PostgreSQL. Switching storage does not migrate existing demo data.
- [Review deployment options](docs/deployment.md) for resource usage, Render setup and verification steps.

## Code map

| Location | Responsibility |
| --- | --- |
| [Storefront](frontend/src/store) | Home page, search, filters, game details and keyboard-accessible gallery |
| [Store state](frontend/src/state.jsx) and [account pages](frontend/src/Account.jsx) | Language, session, cart, wishlist, checkout, receipts and library |
| [Admin editor](frontend/src/Admin.jsx) | Catalog management and listing previews, loaded on demand |
| [Server](backend/server.js) and [Express app](backend/app.js) | Startup, storage selection, static assets and API routing |
| [API](backend/api.js), [authentication](backend/auth.js), [validation](backend/validation.js) and [storage](backend/store.js) | Cookie sessions, price checks in integer cents and transactional orders |

## Project scope

This rebuild preserves the original catalog IDs and redirects old game links. It uses separate `risen_*` tables and excludes legacy accounts, passwords, keys and orders. Social login, email delivery, password recovery, wallet funding and real purchases are outside the demo.

Before hosting your own copy, review the [deployment checklist](docs/deployment.md#before-you-share-it) and [artwork sources and permissions](docs/media.md).
