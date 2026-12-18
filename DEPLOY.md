# Deploy LurkChat

Keep the environment isolated and use non-sensitive content until independent review. This guide targets GitHub Pages and Cloudflare Workers with D1. Node 24 and npm are required. No account tokens belong in the repository or the client.

## Upgrade an existing Windows deployment

From the existing DBATSF-Web checkout, retain the original ignored wrangler.prod.jsonc so the existing D1 binding and Worker name are reused. Do not run first-time setup again.

```powershell
Set-Location "$HOME\DBATSF-Web"
git pull --ff-only origin codex/dbatsf-web
npm.cmd ci
npx.cmd wrangler deploy --config wrangler.prod.jsonc
```

The lurk.baby Pages Function has its own bundled copy of the handler with a production D1 binding. Upgrade the standalone workers.dev endpoint too so old clients cannot submit legacy plaintext posts there. This does not erase older records.

## First deployment from Windows

Install Git and Node 24. In PowerShell, clone the review branch and sign in using the Cloudflare browser window. Choose the intended account. Never send anyone a token.

```powershell
git clone --branch codex/dbatsf-web https://github.com/razlua/DBATS-Talk-Freely.git
cd DBATS-Talk-Freely
npm ci
npx wrangler login
npm run setup:cloudflare
```

The last command creates a new, randomly named D1 database and Worker, applies the schema and enables the workers.dev address. It sets APP_ORIGIN to https://razlua.github.io and saves the binding to the ignored wrangler.prod.jsonc. Approve the schema prompt only for the newly created database. Keep this local file for updates. If prompted to pick a workers.dev subdomain, set it up in your Cloudflare account. The public Worker URL is safe to share with the Pages maintainer. The database UUID, login details and tokens are unnecessary.

## Resume or update

If setup stopped after creating the config, inspect wrangler.prod.jsonc. When the DB binding is missing, check D1 for the generated name first. Add the existing database UUID as shown in wrangler.jsonc, or run the following command only when no database was created.

```powershell
npx wrangler d1 create YOUR-GENERATED-NAME --config wrangler.prod.jsonc --binding DB --update-config
```

With a valid binding, apply new tables and release the Worker.

```powershell
npx wrangler d1 execute DB --remote --config wrangler.prod.jsonc --file worker/schema.sql
npx wrangler deploy --config wrangler.prod.jsonc
```

Record the HTTPS Worker origin. The API route is /api. Configure Cloudflare rate limits, disable request body logging and monitor CPU, storage and D1 usage. Real free-plan compatibility has not been measured. Never place Cloudflare credentials in Pages, the bundle or browser storage.

## GitHub Pages

Use the deployed Worker origin without /api or a trailing slash. The build embeds only the public origin and restricts fetches with CSP. The unconfigured Pages build disables account creation to avoid stranding users.

```powershell
$env:DBATSF_API = "https://dbatsf-test.YOUR-SUBDOMAIN.workers.dev"
npm run build
git fetch origin gh-pages
git worktree add ../dbatsf-pages gh-pages
Copy-Item -Recurse -Force dist/* ../dbatsf-pages/
Copy-Item -Force dist/.nojekyll ../dbatsf-pages/
git -C ../dbatsf-pages add .
git -C ../dbatsf-pages commit -m "Connect DBATSF client to the development Worker"
git -C ../dbatsf-pages push origin gh-pages
```

If the worktree already exists, reuse it and pull the latest branch first. In the repository's Pages settings choose **Deploy from a branch**, **gh-pages**, **/ (root)** and enable HTTPS. Only generated static files belong on that branch. Prefer an isolated custom domain before storing real data. A change of origin makes existing local vaults inaccessible.

## Verification and rollback

1. Confirm the client loads over HTTPS. Confirm the Worker only allows the intended origin in browser preflights. CORS is not authentication.
2. Register disposable IDs in separate browser profiles, compare both fingerprints, exchange messages, lock and unlock, block a contact and confirm delivery stops. Check the browser network panel for absence of passwords, private keys or message plaintext. Confirm acknowledgements remove inbox rows.
3. Inspect reports via an authorized D1 console. Establish a moderation policy before onboarding users. Monitor errors and free-tier consumption.
4. Roll back the Pages build by reverting its release commit and the Worker through Cloudflare version history. Verify compatibility before changes to the schema or vault format. Avoid rolling local keys back or resetting the database because this can break identity and replay protections.

## Abuse controls and policy pages

Publish privacy.html and terms.html beside index.html and check their links. The included documents name the lurk.baby operator and incorporate that site's adult eligibility rules. Obtain legal review of policy text, retention, lawful basis and actual provider settings before production. Review each host separately.

Use a Cloudflare-managed path with a trustworthy CF-Connecting-IP. Where possible, bind a stable random secret of at least 32 bytes as IP_LIMIT_KEY on every instance before enabling the quota. Without a binding the Worker creates one private random key in the D1 limit_config table on first use. Protect the database and avoid exporting that table. Changing the key starts a fresh set of counters. The Worker creates registration_slots and rate_windows and their indexes on demand. No IP backfill or changes to existing accounts are required.

Use edge controls as well. Each admitted request costs a D1 write and rate checks consume database resources. Audit all other public endpoints that write to the same database. A separate legacy Worker cannot enforce the updated handler's limits until it is also upgraded or retired. Use a fresh disposable local database for each browser test run because successful signups consume both available slots.
