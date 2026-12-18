# DBATSF • Don’t Be Afraid to Speak Freely

## Implementation plan

1. Replace the local demo with a browser client served from GitHub Pages. Use a separate Cloudflare Worker and D1 database for signed requests, public keys, consent and opaque delivery. Keep test infrastructure separate from production.
2. Select a library implementation of hybrid HPKE. Evaluate the requested parameter sets against standard suites. Use client-generated ML-DSA identity keys, signed request authentication, Argon2id and local authenticated encryption. Never upload passwords or private keys.
3. Require both parties to approve and independently verify their contact fingerprints. Authenticate the recipient, sender and message ID. Reject substitutions, duplicates, replay and invalid data. Provide explicit blocking and metadata-only reports.
4. Implement a minimal dark responsive inbox, local unlock, account creation and encrypted history. Exercise two clients against local D1. Document deployment, threat model, remaining protocol work and release gates.

## Build prompt

Build the web edition of DBATSF as an open-source, reviewable prototype. Use published protocols and maintained libraries. Keep private keys and plaintext in the browser. Pin contacts through an independent channel, fail closed, and make error states actionable. Test failures at the cryptographic, storage, network and UI boundaries. Explain where trust remains, especially in browser code delivery and key compromise. Never advertise unreviewed security or deploy for sensitive use.
