import { limitContext } from "./limits.js";
import {
  validId,
  uuid,
  verify,
  decode,
  requestFields,
  messageFields,
} from "../src/shared.js";
class Failure extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function check(condition, status = 400, message = "Invalid request") {
  if (!condition) throw new Failure(status, message);
}
function binary(s, n) {
  try {
    return decode(s, n);
  } catch {
    throw new Failure(400, "Invalid encoding");
  }
}
async function handle(req, env) {
  const db = env.DB;
  check(req.method === "POST", 405);
  check(req.headers.get("content-type") === "application/json", 415);
  check(Number(req.headers.get("content-length") ?? Infinity) <= 100000, 413);
  const limits = await limitContext(req, env);
  check(limits, 503, "Unable to verify the network address.");
  const slow = "Too many requests. Try again in one minute.";
  check(await limits.allow("all", 180), 429, slow);
  const r = await req.json().catch(() => null);
  check(
    r &&
      validId(r.id) &&
      uuid(r.nonce) &&
      typeof r.op === "string" &&
      Number.isSafeInteger(r.ts) &&
      Math.abs(Date.now() - r.ts) < 120000 &&
      r.data &&
      Object.getPrototypeOf(r.data) === Object.prototype,
  );
  const { id, op, data: d } = r;
  if (op === "register") check(await limits.allow(op, 10), 429, slow);
  if (op === "send" || op === "globalPost" || op === "report")
    check(await limits.allow("posts", 40), 429, slow);
  const sql = (q, ...args) => db.prepare(q).bind(...args);
  const changed = async (stmt) => (await stmt.run()).meta.changes > 0;
  const lookup = async (name) =>
    sql("SELECT pk FROM users WHERE id=?", name).first("pk");
  const pk = op === "register" ? d.pk : await lookup(id);
  check(
    pk && verify(pk, r.sig, ...requestFields(r)),
    401,
    "Invalid account signature",
  );
  if (op === "register") {
    if (!(await limits.register(id, pk))) {
      check(!(await lookup(id)), 409, "ID already taken");
      throw new Failure(
        429,
        "Two accounts already created from this IP. Sign in to an existing account.",
      );
    }
    return { ok: true };
  }
  check(
    await changed(
      sql("INSERT OR IGNORE INTO nonces VALUES(?,?)", r.nonce, r.ts),
    ),
    409,
    "Request already used",
  );
  // Additive migration for existing installations, only on an explicit link.
  if (op === "link") {
    await db.batch([
      sql(
        "CREATE TABLE IF NOT EXISTS device_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, eid TEXT NOT NULL, iv TEXT NOT NULL, ct TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(owner,eid));",
      ),
      sql(
        "CREATE INDEX IF NOT EXISTS device_cursor ON device_events(owner,seq);",
      ),
    ]);
    return { ok: true };
  }
  if (op === "deviceWrite") {
    check(uuid(d.eid));
    binary(d.iv, 12);
    const length = binary(d.ct).length;
    check(length >= 17 && length <= 48000);
    await db.batch([
      sql(
        "INSERT OR IGNORE INTO device_events(owner,eid,iv,ct,created) VALUES(?,?,?,?,?)",
        id,
        d.eid,
        d.iv,
        d.ct,
        Date.now(),
      ),
      sql(
        "DELETE FROM device_events WHERE owner=? AND created<?",
        id,
        Date.now() - 30 * 86400000,
      ),
    ]);
    return { ok: true };
  }
  if (op === "network") return { provider: req.cf?.asOrganization || null };
  if (op === "globalRead") {
    const rows = await sql(
      `SELECT mid,author,body,created FROM global_posts g
      WHERE created>? AND body LIKE 'LC1.%' AND NOT EXISTS (SELECT 1 FROM contacts WHERE owner=? AND peer=g.author AND state='blocked')
      ORDER BY created DESC,rowid DESC LIMIT 50`,
      Date.now() - 86400000,
      id,
    ).all();
    return { posts: rows.results.reverse() };
  }
  if (op === "globalPost") {
    check(
      d.public === true &&
        typeof d.text === "string" &&
        /^LC1\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]+={0,2}$/.test(d.text) &&
        d.text.length <= 500,
    );
    const length = binary(d.text.split(".")[2]).length;
    check(length >= 17 && length <= 356);
    const now = Date.now();
    const [post] = await db.batch([
      sql(
        "INSERT INTO global_posts SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM global_posts WHERE author=? AND created>?)",
        r.nonce,
        id,
        d.text.trim(),
        now,
        id,
        now - 5000,
      ),
      sql("DELETE FROM global_posts WHERE created<=?", now - 86400000),
    ]);
    check(post.meta.changes > 0, 429, "Wait five seconds between room posts.");
    return { ok: true };
  }
  if (op === "globalRemove") {
    check(uuid(d.mid));
    check(
      await changed(
        sql(
          "UPDATE global_posts SET body='' WHERE mid=? AND author=? AND body LIKE 'LC1.%'",
          d.mid,
          id,
        ),
      ),
      404,
      "Post unavailable",
    );
    return { ok: true };
  }
  if (op === "sync") {
    const linked = d.cursor !== undefined;
    if (linked) check(Number.isSafeInteger(d.cursor) && d.cursor >= 0);
    const [, contacts, incoming, messages, events, available] = await db.batch([
      sql("DELETE FROM nonces WHERE ts<?", Date.now() - 240000),
      sql(
        "SELECT a.peer,a.state,b.state='approved' AS mutual,u.pk FROM contacts a JOIN users u ON a.peer=u.id LEFT JOIN contacts b ON b.owner=a.peer AND b.peer=a.owner WHERE a.owner=?",
        id,
      ),
      sql(
        "SELECT a.owner AS peer,u.pk FROM contacts a JOIN users u ON u.id=a.owner WHERE a.peer=? AND a.state='approved' AND NOT EXISTS (SELECT 1 FROM contacts b WHERE b.owner=? AND b.peer=a.owner) LIMIT 30",
        id,
        id,
      ),
      sql(
        'SELECT mid,sender AS "from",recipient AS "to",tag,enc,ct,sig FROM inbox WHERE recipient=? ORDER BY rowid LIMIT 20',
        id,
      ),
      ...(linked
        ? [
            sql(
              "SELECT seq,eid,iv,ct FROM device_events WHERE owner=? AND seq>? ORDER BY seq LIMIT 20",
              id,
              d.cursor,
            ),
            sql("SELECT tag FROM prekeys WHERE owner=? AND used=0", id),
          ]
        : []),
    ]);
    return {
      linkVersion: 1,
      events: events?.results,
      available: available?.results.map((row) => row.tag),
      pk,
      contacts: contacts.results,
      incoming: incoming.results,
      messages: messages.results,
    };
  }
  if (op === "keys") {
    check(Array.isArray(d.keys) && d.keys.length > 0 && d.keys.length <= 10);
    await db.batch(
      d.keys.map((k) => {
        check(k && k.owner === id && uuid(k.tag));
        binary(k.pub, 1216);
        binary(k.sig, 4627);
        return sql(
          d.linked
            ? "INSERT OR IGNORE INTO prekeys(tag,owner,pub,sig) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM prekeys WHERE owner=? AND used=0)<8"
            : "INSERT OR IGNORE INTO prekeys(tag,owner,pub,sig) VALUES(?,?,?,?)",
          k.tag,
          id,
          k.pub,
          k.sig,
          ...(d.linked ? [id] : []),
        );
      }),
    );
    return { ok: true };
  }
  if (op === "ack") {
    check(
      Array.isArray(d.ids) &&
        d.ids.length > 0 &&
        d.ids.length <= 20 &&
        d.ids.every(uuid),
    );
    await db.batch(
      d.ids.map((mid) =>
        sql("DELETE FROM inbox WHERE recipient=? AND mid=?", id, mid),
      ),
    );
    return { ok: true };
  }
  const peer = d.peer;
  check(validId(peer) && peer !== id);
  const other = await lookup(peer);
  check(other, 404, "Unknown ID");
  if (op === "lookup") return { pk: other };
  if (op === "approve" || op === "block") {
    if (op === "approve") check(other === d.pk, 409, "Identity changed");
    await sql(
      "INSERT INTO contacts VALUES(?,?,?) ON CONFLICT(owner,peer) DO UPDATE SET state=excluded.state",
      id,
      peer,
      op === "approve" ? "approved" : "blocked",
    ).run();
    return { ok: true };
  }
  if (op === "report") {
    check(["spam", "harassment", "impersonation"].includes(d.reason));
    await sql(
      "INSERT OR REPLACE INTO reports VALUES(?,?,?,?)",
      id,
      peer,
      d.reason,
      Date.now(),
    ).run();
    return { ok: true };
  }
  const mutual =
    "EXISTS(SELECT 1 FROM contacts a JOIN contacts b ON b.owner=a.peer AND b.peer=a.owner WHERE a.owner=? AND a.peer=? AND a.state='approved' AND b.state='approved')";
  if (op === "key") {
    const key = await sql(
      "SELECT tag,owner,pub,sig FROM prekeys WHERE owner=? AND used=0 AND " +
        mutual +
        " LIMIT 1",
      peer,
      id,
      peer,
    ).first();
    check(
      key,
      409,
      "Waiting for approval or fresh keys. Ask your contact to unlock LurkChat.",
    );
    return key;
  }
  if (op === "send") {
    const m = d.message;
    check(m && m.from === id && m.to === peer && uuid(m.mid) && uuid(m.tag));
    binary(m.enc, 1120);
    const length = binary(m.ct).length;
    check(length >= 17 && length <= 16016);
    check(
      verify(pk, m.sig, ...messageFields(m)),
      401,
      "Message signature rejected",
    );
    check(
      await changed(
        sql(
          "INSERT OR IGNORE INTO inbox SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM prekeys WHERE tag=? AND owner=? AND used=0) AND " +
            mutual,
          m.mid,
          id,
          peer,
          m.tag,
          m.enc,
          m.ct,
          m.sig,
          m.tag,
          peer,
          id,
          peer,
        ),
      ),
      409,
      "Delivery conflict. Check approval and retry.",
    );
    return { ok: true };
  }
  throw new Failure(400, "Unknown operation");
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    if (new URL(req.url).pathname !== (env.API_PATH || "/api"))
      return new Response(null, { status: 404 });
    if (origin && origin !== env.APP_ORIGIN)
      return new Response(null, { status: 403 });
    const headers = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    if (req.method === "OPTIONS")
      return new Response(null, { headers, status: 204 });
    try {
      return Response.json(await handle(req, env), { headers });
    } catch (e) {
      if (e.status === 429 && e.message.startsWith("Too many"))
        headers["Retry-After"] = "60";
      return Response.json(
        { error: e instanceof Failure ? e.message : "Service unavailable" },
        { headers, status: e instanceof Failure ? e.status : 500 },
      );
    }
  },
};
