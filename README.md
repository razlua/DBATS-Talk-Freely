# LurkChat — Talk freely

An open-source browser messenger for one-to-one conversations. The web client runs at https://lurk.baby/chats/ and on GitHub Pages. Each origin keeps its own vault. Existing protocol labels, vault storage names and repo URLs are preserved for compatibility. A Cloudflare Worker uses D1 to store public identities, approval state, signed public prekeys, encrypted deliveries and reports. The earlier local-only prototype in `DBATS-Talk-Freely/` is historical. Build from the repository root.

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

## Link another browser or phone

Use the same LurkChat site on both devices. A password only unlocks an existing vault. Do not register your ID again.

1. Unlock the original browser and open **Settings & browser checks → Link a browser**. Confirm your password and choose **Download encrypted file**.
2. Transfer the file directly to a trusted device. It contains the encrypted account identity, history, contact pins, current room key and sync secret. Do not send it to support, chat or email.
3. Choose **Link this browser → Choose link file** on the other device. Select the file, enter the existing ID and password, then choose **Link and unlock**. Delete transfer copies once verified.
4. Either browser can now use **Unlock account** independently. Sync runs while the tab is visible. The import refuses to overwrite an existing local vault.

Use a fresh export for each device. Browser settings and later room-key changes stay local. Both browsers have full account access and no independent revocation. A device offline for over 30 days can miss history. This feature requires an updated relay, available on lurk.baby/chats. A standalone Worker must also be upgraded before it supports linking.

## Build and tests

- `npm run build` produces `dist/` including bundled dependencies and third-party notices. The web edition uses JavaScript and WebAssembly. No native build or CMake toolchain is required.
- `npm test` exercises the crypto and Worker logic with Node's SQLite implementation, including password failures, tampering, impersonation, replay, invalid requests, blocking and delivery.
- `python test/browser.py` runs a two-profile desktop/mobile Chromium test against the local Wrangler instance. The test runner needs Python Playwright and Chromium at `/usr/bin/chromium`. Use a disposable local database.
- [Deployment](DEPLOY.md) · [Threat model](SECURITY.md) · [Plan and prompt](PLAN.md) · [MIT license](LICENSE)

## Global Chat and privacy settings

In **Global Chat → Set up room key**, generate and save a key, then use **Room key → Copy key**. Exchange it through a trusted channel, such as a verified encrypted DM. The other member pastes and saves it. Never send the key in Global Chat. Changing your local key selects a different room. Share a fresh key with remaining members to exclude someone from future posts. Blocking alone does not revoke a key.

The browser decrypts matching posts from the latest 50 visible feed entries across all rooms in the last 24 hours. The server sees account IDs and ciphertext. Select **Block / report** to manage a sender or **Remove** to retract your own post. Reports include IDs and the reason only.

DM settings offer Hybrid and Hybrid + padding. Both use X-Wing HPKE. Padding sets a fixed 16 KB encrypted payload before the authentication tag. Optional encrypted receipts apply to new messages while enabled. Sent means accepted by the relay. Read means the recipient’s client reported the message appearing in a focused chat. Receipts require available prekeys and compatible clients. Use a random ID if you do not want your name in the server directory.

Open **Settings & browser checks** after unlocking, or use **Privacy & security → Check browser** before signing in. The page checks secure context, Web Crypto, browser locks and observable script changes. Signed-in users can ask their own relay for the network provider and choose a vault idle timer. Browser checks cannot certify VPN use, inspect all extensions or prove that this page is safe. No third-party IP lookup is used.

## Privacy and abuse controls

First registration opens the **Isolation tutorial**. The optional preset sets a one-minute idle lock, enables padded DMs and clears pending read receipts while disabling future ones. It only changes this browser. The tutorial is available again in Settings. The [privacy notice](public/privacy.html) and [terms](public/terms.html) cover the lurk.baby deployment and link to the host's policies. Other operators must replace these notices with their own before hosting.

Each public IP has two successful signup slots on the updated API, starting when enforcement is deployed. Existing accounts are unaffected. Shared networks share the allowance. The per-minute limits are 180 API requests, 10 signup attempts and 40 combined direct message, room post and report attempts. Room posts also have a five-second per-account cooldown. See [DEPLOY.md](DEPLOY.md) for operational constraints.
