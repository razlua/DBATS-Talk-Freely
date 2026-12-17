# Deploy a DBATSF development instance

Keep the environment isolated and use non-sensitive content until independent review. This guide targets GitHub Pages and Cloudflare Workers with D1. Node 24 and npm are required. No account tokens belong in the repository or the client.

## Cloudflare

From the repository root in PowerShell, run the following using an account with permission to deploy Workers and manage D1.

```powershell
npm ci
npm test
npx wrangler login
npx wrangler d1 create dbatsf-test
Copy-Item wrangler.jsonc wrangler.prod.jsonc
```

In the ignored copy, replace the all-zero database ID with the returned UUID. Set APP_ORIGIN to the exact Pages origin, normally `https://razlua.github.io`, without a repository path or trailing slash. Remove the assets field for this API-only deployment. The Worker name and database name must match the intended environment. Keep the DB binding named DB. Do not overwrite another project.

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
