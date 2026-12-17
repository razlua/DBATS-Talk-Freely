# DBATSF — Don’t Be Afraid to Speak Freely

An open-source browser messenger for one-to-one conversations. The static client runs on GitHub Pages. A Cloudflare Worker uses D1 to store public identities, approval state, signed public prekeys, encrypted deliveries and reports. The earlier local-only prototype in `DBATS-Talk-Freely/` is historical. Build from the repository root.

**Security status** · Independent review is required before production. Use non-sensitive messages while testing. Read [SECURITY.md](SECURITY.md) for what the design protects and where it can fail.

## Run locally

Install Node.js 24 LTS and Git. The same commands work in Windows PowerShell, macOS and Linux.

```sh
git clone --branch codex/dbatsf-web https://github.com/razlua/DBATS-Talk-Freely.git
cd DBATS-Talk-Freely
npm ci
npm test
npm run preview
```

Open http://localhost:3000 in two browser profiles. The preview runs the Worker in Miniflare with persistent local D1. For Wrangler development, use `npm run db:local` followed by `npm run dev` and open http://localhost:8787 instead. Those databases are separate. A static file server alone cannot run the API.

1. Choose a unique lowercase ID and a long, unique passphrase in each browser. The password unlocks that browser's encrypted vault. Protect the browser profile. Clearing site data, changing origins or losing the password can permanently lock you out.
2. Select your ID and exchange full fingerprints in person or over an independently trusted channel.
3. Choose **New conversation**, enter the other ID and paste the fingerprint received independently. Both people must approve. Leave the tabs open for sync, or click the sync status on desktop.
4. Send a message. The other browser polls every ten seconds while visible. A sender can queue up to the recipient's remaining supply of eight one-time keys while that recipient is offline. The recipient replenishes the pool on sync.
5. **Contact details** offers blocking and metadata-only reporting. **Lock** reloads the app and drops the open vault from application state.

## Build and tests

- `npm run build` produces `dist/` including bundled dependencies and third-party notices. The web edition uses JavaScript and WebAssembly. No native build or CMake toolchain is required.
- `npm test` exercises the crypto and Worker logic with Node's SQLite implementation, including password failures, tampering, impersonation, replay, invalid requests, blocking and delivery.
- `python test/browser.py` runs a two-profile desktop/mobile Chromium test against the local Wrangler instance. The test runner needs Python Playwright and Chromium at `/usr/bin/chromium`. Use a disposable local database.
- [Deployment](DEPLOY.md) · [Threat model](SECURITY.md) · [Plan and prompt](PLAN.md) · [MIT license](LICENSE)

## Global Chat and privacy settings

Global Chat is a public room for signed-in accounts. It uses a separate composer and a confirmation on the first post after unlock. Public posts are readable by the operator. They have no end-to-end encryption. The feed shows the latest 50 visible posts from the last 24 hours. Select **Block / report** to manage a sender or **Remove** to retract your own post. Blocking hides that account's posts for you and disables DMs. Other accounts can still see public posts.

Open **Settings & browser checks** after unlocking, or use **Privacy & security → Check browser** before signing in. The page checks secure context, Web Crypto, browser locks and observable script changes. Signed-in users can ask their own relay for the network provider and choose a vault idle timer. Browser checks cannot certify VPN use, inspect all extensions or prove that this page is safe. No third-party IP lookup is used.
