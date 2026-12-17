import test from "node:test";
import assert from "node:assert/strict";
import {
  identity,
  prekey,
  seal,
  receive,
  vaultKey,
  lock,
  unlock,
  fingerprint,
} from "../src/crypto.js";
import { encode, decode, sign, messageFields } from "../src/shared.js";
function alter(value) {
  const bytes = decode(value);
  bytes[0] ^= 1;
  return encode(bytes);
}
test("wrong password, account mix-up and modified vault fail authentication", async () => {
  const user = identity("alex");
  user.messages.push({ text: "only here" });
  const box = await lock(user, await vaultKey("test password 123"));
  assert(!JSON.stringify(box).includes("only here"));
  await assert.rejects(unlock("alex", "bad password", box));
  await assert.rejects(unlock("other", "test password 123", box));
  await assert.rejects(
    unlock("alex", "test password 123", { ...box, data: alter(box.data) }),
  );
  assert.deepEqual((await unlock("alex", "test password 123", box)).user, user);
});
test("no key substitution, impersonation, ciphertext alteration, replay or blocked delivery", async () => {
  const a = identity("alice"),
    b = identity("bob"),
    eve = identity("bob");
  const peer = (u) => ({ id: u.id, pk: u.pk, approved: true });
  const key = await prekey(b);
  b.keys.push(key);
  assert.notEqual(
    await fingerprint("bob", b.pk),
    await fingerprint("bob", eve.pk),
  );
  await assert.rejects(seal(a, peer(b), (await prekey(eve)).public, "hi"));
  await assert.rejects(
    seal(a, peer(b), { ...key.public, pub: alter(key.public.pub) }, "hi"),
  );
  const m = await seal(a, peer(b), key.public, "secret hello");
  assert(!JSON.stringify(m).includes("secret hello"));
  await assert.rejects(receive(b, { ...peer(a), blocked: true }, m));
  await assert.rejects(receive(b, { ...peer(a), pk: eve.pk }, m));
  await assert.rejects(receive(b, peer(a), { ...m, ct: alter(m.ct) }));
  const forged = { ...m, ct: alter(m.ct) };
  forged.sig = sign(a.sk, ...messageFields(forged));
  await assert.rejects(receive(b, peer(a), forged));
  assert.equal(b.keys.length, 1);
  await receive(b, peer(a), m);
  assert.equal(b.messages[0].text, "secret hello");
  assert.equal(b.keys.length, 0);
  await assert.rejects(receive(b, peer(a), m));
});

import { encryptPost, decryptPost, roomSecret } from "../src/room.js";
test("room posts require the correct secret, author and message ID", async () => {
  const secret = roomSecret(),
    mid = crypto.randomUUID();
  const body = await encryptPost(secret, "alice", mid, "hidden 👋");
  const post = { author: "alice", mid, body };
  assert(!body.includes("hidden"));
  assert.equal(await decryptPost(secret, post), "hidden 👋");
  await assert.rejects(decryptPost(roomSecret(), post));
  await assert.rejects(decryptPost(secret, { ...post, author: "other" }));
  await assert.rejects(
    decryptPost(secret, { ...post, mid: crypto.randomUUID() }),
  );
  await assert.rejects(decryptPost(secret, { ...post, body: "plaintext" }));
  await assert.rejects(encryptPost(secret, "alice", mid, "x".repeat(341)));
});
test("padded messages have equal length and encrypted read receipts update only the sender's matching DM", async () => {
  const a = { ...identity("alice"), approved: true, padded: true },
    b = { ...identity("bob"), approved: true, receipts: true };
  a.keys.push(await prekey(a));
  b.keys.push(await prekey(b), await prekey(b));
  const m = await seal(a, b, b.keys[0].public, "hi");
  const other = await seal(a, b, b.keys[1].public, "x".repeat(4000));
  assert.equal(m.ct.length, other.ct.length);
  await receive(b, a, m);
  assert.equal(b.messages[0].text, "hi");
  assert(b.messages[0].receiptPending);
  a.messages.push(
    { peer: "bob", mine: true, mid: m.mid },
    { peer: "eve", mine: true, mid: m.mid },
  );
  const receipt = await seal(b, a, a.keys[0].public, { read: [m.mid] });
  assert(!JSON.stringify(receipt).includes(m.mid));
  assert.equal(await receive(a, b, receipt), "receipt");
  assert(a.messages[0].read);
  assert(!a.messages[1].read);
  assert.equal(a.messages.length, 2);
});

import { startLink, applyEvent } from "../src/devices.js";
test("separately linked browsers decrypt replenished prekeys and deduplicate encrypted history", async () => {
  const alice = { ...identity("alice"), approved: true };
  const bob = { ...identity("bobby"), link: startLink(), approved: true };
  const linked = structuredClone(bob);
  const key = await prekey(bob);
  bob.keys.push(key);
  const packet = await seal(alice, bob, key.public, "test private DM");
  await receive(linked, alice, packet);
  assert.equal(linked.messages[0].text, "test private DM");
  const event = linked.link.pending[0];
  assert(!JSON.stringify(event).includes("test private DM"));
  await assert.rejects(applyEvent(bob, { ...event, ct: alter(event.ct) }));
  await assert.rejects(applyEvent({ ...bob, link: startLink() }, event));
  await applyEvent(bob, event);
  await applyEvent(bob, event);
  assert.equal(bob.messages.length, 1);
  assert.equal(bob.keys.length, 0);
  await assert.rejects(receive(bob, alice, packet));
});
