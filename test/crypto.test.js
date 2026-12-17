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
