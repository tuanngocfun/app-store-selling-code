# Deploy Risen Gaming

The React app and API share one origin, one service and one port. The root Dockerfile builds the site in a separate stage and brings only production packages, the API, seed catalog and built site into the runtime image. No frontend URL or CORS configuration is needed.

## Before you share it

1. Keep old SQL data and credentials out of your service. Removing them from the current files does not remove them from Git history. Revoke old tokens and rotate affected credentials following [GitHub’s guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository). Keep secrets in the host’s environment settings.
2. Review [image sources and permissions](media.md). Replace any artwork you cannot distribute. Keep demo accounts and orders separate from real customer information.
3. Use one instance for SQLite. Back up the volume or database separately if the data matters. Choose an external PostgreSQL database for multiple replicas. There is no automatic data transfer when switching databases.

## Railway

Use the existing GitHub service connected to `main`. Set the root directory to `/` and clear custom build and start commands. The [Dockerfile](../Dockerfile) builds both packages. [railway.json](../railway.json) selects Docker, one replica, a single failure retry, a health check at `/healthz` and sleep where available. Only changes to build inputs should trigger a new [automatic deployment](https://docs.railway.com/deployments/github-autodeploys).

1. Open the latest deployment and compare its commit with GitHub. A build showing only the old diagrams and a Railpack detection error used the original tree. Choose **Deploy Latest Commit** from the command palette if the update did not start.
2. Without a volume or `DATABASE_URL`, Railway starts a **temporary demo**. The banner warns users that test accounts, orders and catalog edits can disappear on restart or redeploy. Enable storage before entering anything worth keeping. No previous demo data is copied when you attach storage.
3. Open **Settings → Networking → Generate Domain**. Select the app's listening port from the deployment logs. Railway normally supplies `PORT`. If you set it manually to `5000`, use that same target port.
4. Follow the checks below. Set optional `ADMIN_EMAIL` and `ADMIN_PASSWORD` as private service variables for admin access.

### Keep accounts and orders

Attach one [volume](https://docs.railway.com/volumes) at `/state` to the same service. Leave `DATABASE_URL` unset. Set `RAILWAY_RUN_UID=0` and `ALLOW_EPHEMERAL=false` and deploy the changes together. The server prepares the app subdirectory, switches to the unprivileged Node account and stores SQLite at `/state/risen/store.sqlite`. The strict setting prevents a new empty store if the mount goes missing. Verify the temporary banner disappears.

Alternatively use a managed PostgreSQL URL in `DATABASE_URL` and omit the volume and UID override. The app does not provision a separate database service.

For a manual CLI deployment of persistent SQLite, use Python 3.9+ and Railway CLI 5.91.2. Run `python3 scripts/deploy-railway.py --check` for a local packaging check or `python3 scripts/deploy-railway.py` to sign in, select the service URL and review the changes. The helper always targets **production**. It stages the local Docker inputs and uploads them after confirmation. Use the dashboard steps above for normal GitHub updates.

### Credit usage

[Railway's trial and Free plan](https://docs.railway.com/pricing/free-plan) have different idle behavior. A trial grants $5 once for up to 30 days and services do not automatically sleep. When the trial ends, choose Free and redeploy. Free offers $5 of usage per month, 0.5 GB of RAM per service and a 0.5 GB volume. Free services sleep after 5–10 minutes without outbound traffic. Keep-alive monitors can prevent sleep. Running out of credits stops services.

[Builds are free](https://docs.railway.com/pricing/plans). The running app uses CPU, memory, data transfer and any persistent storage you attach. The store avoids background polling, serves compressed bundles and responsive images, and lets browsers revalidate unchanged catalog responses. Check actual usage in the dashboard.

## Render Free with external PostgreSQL

[Render Free](https://render.com/docs/free) sleeps after 15 idle minutes, loses local file changes on sleep, restart or redeployment and has a 30-day limit on its free PostgreSQL database. A [Neon Free](https://neon.com/pricing) database is a practical choice for a longer-lived demo within its usage limits.

1. Create an empty PostgreSQL database. Get its TLS connection string from the provider. Keep it private.
2. Connect the clean repository to [Render Blueprints](https://render.com/docs/blueprint-spec). Select the branch containing `render.yaml` and review the plan. The Blueprint explicitly selects one free web service and creates no database.
3. Fill the `DATABASE_URL` prompt. Add optional admin credentials to the service environment. Deploy. Automatic deploys are off, so trigger a new deploy after later changes.
4. For a short disposable preview, create a free Docker web service manually instead, set `ALLOW_EPHEMERAL=true` and leave `DATABASE_URL` unset. All accounts, edits and receipts can disappear after an idle period. Never use this mode for data you need to keep.

## Verify after deploy

- Open `/healthz` and confirm the response is `{"status":"ok"}`. Check `/api/products` for the catalog. A new store has 14 entries.
- Refresh a direct link such as `/game/18`. Verify the artwork loads and switch languages.
- Use a test account to save a game, place a demo order and open the receipt in My library. Sign out and back in.
- Restart the service and check the receipt again if you configured persistent storage. Monitor actual resource usage and credit consumption.

## Local Docker check

```sh
docker build -t risen-demo .
docker run --rm -p 127.0.0.1:5000:5000 -v risen-local:/app/.local risen-demo
```

For a deployment on another provider set `PORT` as needed, provide durable storage and configure the trust and HTTPS settings in the [main guide](../README.md). Platform quotas and pricing can change.
