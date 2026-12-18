import { encryptPost, decryptPost, roomSecret } from "../src/room.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../worker/index.js";
import { identity, prekey, seal, receive } from "../src/crypto.js";
import { signedRequest } from "../src/shared.js";

// Exercise the Worker's actual SQL in an isolated SQLite database.
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("worker/schema.sql", "utf8"));
  const DB = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        run: () => statement.run(),
        first: (col) => statement.get()?.[col],
        bind(...args) {
          return {
            first: (col) =>
              col ? statement.get(...args)?.[col] : statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
            all: () => ({ results: statement.all(...args) }),
            batch: () =>
              statement.columns().length
                ? { results: statement.all(...args) }
                : { meta: statement.run(...args) },
          };
        },
      };
    },
    batch: (items) => items.map((item) => item.batch()),
  };
  return async (input, status = 200, headers = {}) => {
    const body = typeof input === "string" ? input : JSON.stringify(input);
    const response = await worker.fetch(
      new Request("https://test.invalid/api", {
        method: "POST",
        body,
        headers: {
          "content-length": String(Buffer.byteLength(body)),
          "content-type": "application/json",
          "CF-Connecting-IP": "192.0.2.1",
          ...headers,
        },
      }),
      { DB, APP_ORIGIN: "https://app.invalid" },
    );
    const data = await response.json().catch(() => ({}));
    assert.equal(response.status, status, data.error);
    return data;
  };
}
test("reject malformed and unauthenticated traffic", async () => {
  const call = fixture();
  for (const x of ["{", "null", {}, [], { id: "A".repeat(200) }])
    await call(x, 400);
  await call({}, 403, { origin: "https://bad.invalid" });
  await call({}, 415, { "content-type": "text/plain" });
  await call("a".repeat(100001), 413);
  const a = identity("alice");
  await call(signedRequest(a, "register", { pk: a.pk }));
  await call(signedRequest(identity("alice"), "sync"), 401);
  await call(signedRequest(a, "report", { peer: "alice" }), 400);
  await call(signedRequest(a, "keys", { keys: [null] }), 400);
  const r = signedRequest(a, "sync");
  await call(r);
  await call(r, 409);
  await call({ ...signedRequest(a, "sync"), op: "keys" }, 401);
});
test("mutual consent, atomic prekey use, inbox isolation, blocking and reports", async () => {
  const call = fixture(),
    a = identity("alice"),
    b = identity("bob");
  const invoke = (u, op, data, status) =>
    call(signedRequest(u, op, data), status);
  for (const u of [a, b]) await invoke(u, "register", { pk: u.pk });
  await invoke(a, "register", { pk: a.pk }, 409);
  b.keys.push(await prekey(b), await prekey(b));
  const keys = b.keys.map((k) => k.public);
  await invoke(b, "keys", { keys });
  await invoke(a, "approve", { peer: b.id, pk: b.pk });
  await invoke(a, "key", { peer: b.id }, 409);
  assert.equal((await invoke(b, "sync")).incoming[0].peer, a.id);
  await invoke(b, "approve", { peer: a.id, pk: a.pk });
  const k = await invoke(a, "key", { peer: b.id });
  const m = await seal(a, { ...b, approved: true }, k, "hi");
  await invoke(a, "send", { peer: b.id, message: m });
  await invoke(b, "keys", { keys });
  const again = await seal(a, { ...b, approved: true }, k, "hi again");
  await invoke(a, "send", { peer: b.id, message: again }, 409);
  await invoke(a, "ack", { ids: [m.mid] });
  const state = await invoke(b, "sync");
  assert.equal(state.messages.length, 1);
  await receive(b, { ...a, approved: true }, state.messages[0]);
  await invoke(b, "ack", { ids: [m.mid] });
  assert.equal((await invoke(b, "sync")).messages.length, 0);
  const next = await invoke(a, "key", { peer: b.id });
  await invoke(b, "block", { peer: a.id });
  await invoke(
    a,
    "send",
    {
      peer: b.id,
      message: await seal(a, { ...b, approved: true }, next, "hi"),
    },
    409,
  );
  await invoke(b, "report", { peer: a.id, reason: "spam" });
  await invoke(b, "report", { peer: a.id, reason: "unrestricted text" }, 400);
});
test("Global Chat is opt-in, authenticated, rate limited and respects blocks and deletion", async () => {
  const call = fixture(),
    a = identity("alice"),
    b = identity("bob");
  const send = (u, op, data, status) =>
    call(signedRequest(u, op, data), status);
  for (const u of [a, b]) await send(u, "register", { pk: u.pk });
  const key = roomSecret(),
    mid = crypto.randomUUID();
  const post = {
    public: true,
    text: await encryptPost(key, a.id, mid, "<b>hello</b>"),
  };
  for (const input of [
    { public: true, text: "hello" },
    { public: true, text: " " },
    { public: true, text: "a".repeat(501) },
  ])
    await send(a, "globalPost", input, 400);
  await send(identity("alice"), "globalPost", post, 401);
  await call(signedRequest(a, "globalPost", post, mid));
  await send(a, "globalPost", post, 429);
  assert.equal((await send(b, "sync")).posts, undefined);
  const [row] = (await send(b, "globalRead")).posts;
  assert.equal(row.author, a.id);
  assert.equal(row.body, post.text);
  assert.equal(await decryptPost(key, row), "<b>hello</b>");
  await send(b, "globalRemove", { mid: row.mid }, 404);
  await send(b, "block", { peer: a.id });
  assert.deepEqual((await send(b, "globalRead")).posts, []);
  await send(a, "globalRemove", { mid: row.mid });
  assert.deepEqual((await send(a, "globalRead")).posts, []);
  await send(a, "globalPost", post, 429);
});

test("encrypted device journal is signed, idempotent and isolated per account", async () => {
  const call = fixture(),
    a = identity("alice"),
    b = identity("bobby");
  for (const u of [a, b])
    await call(signedRequest(u, "register", { pk: u.pk }));
  await call(signedRequest(a, "link"));
  const row = {
    eid: crypto.randomUUID(),
    iv: btoa("a".repeat(12)),
    ct: btoa("b".repeat(32)),
  };
  await call(signedRequest(a, "deviceWrite", row));
  await call(signedRequest(a, "deviceWrite", row));
  await call(signedRequest(a, "deviceWrite", { ...row, ct: "plaintext" }), 400);
  const sync = (u, cursor) => call(signedRequest(u, "sync", { cursor }));
  const state = await sync(a, 0);
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].ct, row.ct);
  assert.deepEqual((await sync(a, state.events[0].seq)).events, []);
  assert.deepEqual((await sync(b, 0)).events, []);
  assert.equal((await call(signedRequest(a, "sync"))).events, undefined);
});

test("IP signup slots count successful registrations only and rate limits cover malformed input", async () => {
  const call = fixture(),
    users = ["alice", "bobby", "charlie"].map(identity);
  const register = (u, status = 200, headers) =>
    call(signedRequest(u, "register", { pk: u.pk }), status, headers);
  await register(users[0]);
  await register(users[0], 409);
  await register(users[1]);
  await register(users[2], 429, { "X-Forwarded-For": "203.0.113.1" });
  await register(users[2], 200, { "CF-Connecting-IP": "192.0.2.2" });
  await call(signedRequest(users[0], "sync"));
  for (let i = 0; i < 6; i++) await register(users[0], 409);
  await register(users[0], 429);
  const isolated = { "CF-Connecting-IP": "192.0.2.3" };
  for (let i = 0; i < 180; i++) await call("{", 400, isolated);
  await call("{", 429, isolated);
  await call(signedRequest(users[1], "sync"));
});

test("message and report attempts share a separate window and missing edge IP fails closed", async () => {
  const call = fixture(),
    user = identity("alice");
  await call({}, 503, { "CF-Connecting-IP": "" });
  await call(signedRequest(user, "register", { pk: user.pk }));
  for (let i = 0; i < 40; i++)
    await call(
      signedRequest(user, i % 2 ? "report" : "send", { peer: user.id }),
      400,
    );
  await call(signedRequest(user, "globalPost", {}), 429);
  await call(signedRequest(user, "sync"));
});
