# Risen Gaming

Browse a bilingual PC game catalog, keep a wishlist, and try a full demo checkout. The store shows USD sample prices. Orders generate **DEMO** receipts and sample codes. It never collects card information or issues real licenses.

![Risen Gaming desktop storefront](docs/preview/desktop.webp)

[Phone layout](docs/preview/mobile.webp) · [Search and cart walkthrough](docs/preview/store.gif) · [Hosting guide](docs/deployment.md) · [Artwork sources](docs/media.md)

## Try the store

- Browse in English or Vietnamese. Filter by genre or price, compare screenshots, and reopen recently viewed games.
- Save games for later, move a wishlist into the cart, undo a removal and review the total before checkout.
- Sign in to keep a library of demo receipts. An administrator can filter the catalog and preview a listing before saving.
- [Deploy from the repository root](docs/deployment.md#railway) with one Node service. The first Railway preview can run without a database service. Its notice means data can reset.

## Run locally

Use Node 24 and pnpm 11.18.0. The root workspace installs both the Vite frontend and the Express API. Run these commands at the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open [the local store](http://127.0.0.1:5000) on the same machine. If you work over SSH, forward TCP port 5000 in your IDE. The default listener is loopback only. Other users on the same host may reach a loopback port, so use sample accounts.

The first start creates a local SQLite database in `.local/risen.sqlite` and seeds 14 games. Use a separate test email and password when trying the sign-up flow. A guest cart merges into the signed-in cart on this browser. Wishlists, orders and library entries live in the database. Try searching for “witcher”, adding the game to your cart, signing up and confirming a demo order.

### Configuration

Copy `.env.example` to `.env` for local overrides. Leave it out of Git.

| Setting | Behavior |
| --- | --- |
| `HOST`, `PORT` | Local defaults are `127.0.0.1` and `5000`. The container listens on all interfaces using the platform port. |
| `DATABASE_URL` | Optional PostgreSQL connection string. Takes precedence over SQLite. Use a dedicated database with table creation permission and your provider's TLS settings. |
| `SQLITE_PATH` | A local database file path. Railway volume storage takes precedence. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Set both before starting to provision a separate admin. Use a unique password of 12–128 characters. Sign in at `/admin` to manage games. |
| `TRUST_PROXY`, `SECURE_COOKIES` | Set both to `true` only behind a single trusted HTTPS proxy. Render and Railway enable these automatically. |

Admin accounts are provisioned from the environment. An email already used for customer sign-up cannot become an admin. Change the configured password and restart to rotate credentials. Remove both settings to disable admin access. Catalog changes persist across restarts. Product images can use a bundled catalog path or an HTTPS URL you control. Prices are stored as integer cents.

## Develop and test

Run `pnpm dev` and `pnpm dev:ui` in separate terminals to watch backend and frontend files. Visit the URL printed by Vite. The development proxy assumes the default API port 5000.

| Command | Checks |
| --- | --- |
| `pnpm build` | Produces responsive WebP variants and Brotli-compressed CSS and JavaScript in `frontend/dist`. |
| `pnpm test` | Exercises sessions, checkout, catalog edits, HTTP caching and Railway startup modes. Build first to include the real static bundle test. |
| `TEST_DATABASE_URL=… pnpm test` | Uses temporary schemas for API tests in a dedicated PostgreSQL test database. |
| `CHROME_PATH=/path/to/chromium pnpm test:browser` | Runs shopper and administrator flows against the built app and disposable databases. |
| `CHROME_PATH=/path/to/chromium pnpm preview` | Regenerates the desktop, mobile and GIF previews in `docs/preview`. |
| `pnpm media` | Optional artwork conversion, with separate [source requirements](docs/media.md). |

## Code map

- `frontend/src/store` contains the responsive storefront, search, filter controls and keyboard-accessible gallery. The admin editor loads on demand.
- `frontend/src/state.jsx` handles request state, language, carts and session data. `Account.jsx` implements authentication, checkout, receipts and library pages.
- `backend/server.js` starts one web process. `app.js` serves the built UI, health endpoint and same-origin API.
- `backend/api.js`, `auth.js`, `validation.js` and `store.js` implement API routes, cookie sessions, input validation and transactional storage. PostgreSQL uses up to three connections.
- `backend/catalog.json` seeds a fresh database once. Editing the seed never overwrites a store that has already been initialized.

## Scope of the modernization

This version replaces the Create React App build, legacy SQL bootstrap and old API contracts. It preserves the catalog IDs, redirects old game links, and uses separate `risen_*` tables. Existing user records, passwords, keys and orders are excluded. The old database dumps are unnecessary.

This is a student demo. Social login, email delivery, password recovery, wallet funding, real payments and key fulfillment are outside this build. Before a public release, [review the hosting checklist](docs/deployment.md) and confirm rights to any artwork you use.
