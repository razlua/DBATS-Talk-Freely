import { encode, utf } from "../src/shared.js";

// Lazy initialization supports existing D1 installations. Prefer an independent
// Cloudflare secret. The fallback protects against a table-only disclosure.
const init = [
  "CREATE TABLE IF NOT EXISTS limit_config (id INTEGER PRIMARY KEY, secret TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS registration_slots (tag TEXT NOT NULL, token TEXT PRIMARY KEY)",
  "CREATE INDEX IF NOT EXISTS signup_tag ON registration_slots(tag)",
  "CREATE TABLE IF NOT EXISTS rate_windows (tag TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS window_expiry ON rate_windows(expires)",
];
const ready = new WeakMap();
async function setup(db, secret) {
  for (const query of init) await db.prepare(query).run();
  if (!secret) {
    await db
      .prepare("INSERT OR IGNORE INTO limit_config VALUES(1,?)")
      .bind(encode(crypto.getRandomValues(new Uint8Array(32))))
      .run();
    secret = await db
      .prepare("SELECT secret FROM limit_config WHERE id=1")
      .first("secret");
  }
  return crypto.subtle.importKey(
    "raw",
    utf(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}
export async function limitContext(req, env) {
  const db = env.DB;
  const ip = req.headers.get("CF-Connecting-IP");
  if (!ip) return null;
  if (!ready.has(db))
    ready.set(
      db,
      setup(db, env.IP_LIMIT_KEY).catch((e) => {
        ready.delete(db);
        throw e;
      }),
    );
  const key = await ready.get(db);
  const tag = async (kind) =>
    encode(await crypto.subtle.sign("HMAC", key, utf(kind + "|" + ip)));
  return {
    async allow(kind, max) {
      const now = Date.now();
      const row = await db
        .prepare(
          `INSERT INTO rate_windows VALUES(?,?,1)
     ON CONFLICT(tag) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
     expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
     WHERE expires<=? OR hits<? RETURNING hits`,
        )
        .bind(await tag(kind), now + 60000, now, now, now, max)
        .first();
      if (row?.hits === 1 && kind === "all")
        await db
          .prepare("DELETE FROM rate_windows WHERE expires<=?")
          .bind(now)
          .run();
      return !!row;
    },
    async register(id, pk) {
      const digest = await tag("signup");
      const token = crypto.randomUUID();
      // D1 executes the batch as one transaction. Duplicate IDs consume no slot.
      // Keep opaque random tokens instead of an IP-to-account mapping.
      const [, result] = await db.batch([
        db
          .prepare(
            `INSERT INTO registration_slots SELECT ?,? WHERE
      (SELECT count(*) FROM registration_slots WHERE tag=?)<2
      AND NOT EXISTS(SELECT 1 FROM users WHERE id=?)`,
          )
          .bind(digest, token, digest, id),
        db
          .prepare(
            "INSERT INTO users SELECT ?,? WHERE EXISTS(SELECT 1 FROM registration_slots WHERE token=?)",
          )
          .bind(id, pk, token),
      ]);
      return result.meta.changes > 0;
    },
  };
}
