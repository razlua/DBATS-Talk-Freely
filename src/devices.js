import { decode, encode, pack, utf, uuid, validId } from "./shared.js";

export function startLink() {
  return {
    root: encode(crypto.getRandomValues(new Uint8Array(32))),
    cursor: 0,
    pending: [],
    spent: [],
  };
}
// Separate keys for encrypted account history and the post-link pool of
// single-use KEM keys. The random root only travels in the offline vault file.
export async function derive(user, purpose, tag = "") {
  const material = await crypto.subtle.importKey(
    "raw",
    decode(user.link.root, 32),
    "HKDF",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-512",
      salt: pack("device-v1", user.id),
      info: pack(purpose, tag),
    },
    material,
    256,
  );
  return new Uint8Array(bits);
}
async function historyKey(user) {
  return crypto.subtle.importKey(
    "raw",
    await derive(user, "history"),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
function params(user, eid, iv) {
  if (!uuid(eid)) throw Error("Invalid sync ID");
  return {
    name: "AES-GCM",
    iv,
    additionalData: pack("history-v1", user.id, eid),
  };
}
export async function queueEvent(user, event, eid = crypto.randomUUID()) {
  if (!user.link) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // JSON permits trailing whitespace. Pad the encrypted sync copy too, so it
  // cannot reveal the size of a padded DM through a second request.
  let data = utf(JSON.stringify(event));
  if (event.kind === "message") {
    const padded = new Uint8Array(24576).fill(32);
    padded.set(data);
    data = padded;
  }
  const ct = await crypto.subtle.encrypt(
    params(user, eid, iv),
    await historyKey(user),
    data,
  );
  user.link.pending.push({ eid, iv: encode(iv), ct: encode(ct) });
}
export async function applyEvent(user, row) {
  const pt = await crypto.subtle.decrypt(
    params(user, row.eid, decode(row.iv, 12)),
    await historyKey(user),
    decode(row.ct),
  );
  const event = JSON.parse(new TextDecoder().decode(pt));
  const { kind, peer } = event;
  if (!validId(peer) || peer === user.id) throw Error("Invalid sync peer");
  let contact = user.peers.find((p) => p.id === peer);
  if (kind === "contact") {
    decode(event.pk, 2592);
    if (!contact) {
      contact = { id: peer, pk: event.pk };
      user.peers.push(contact);
    }
    if (contact.pk !== event.pk) throw Error("Linked contact identity changed");
    contact.blocked = event.blocked;
    contact.approved = !event.blocked;
  } else if (kind === "message") {
    if (!user.messages.some((m) => m.mid === row.eid)) {
      const { mine, text, at } = event;
      user.messages.push({ peer, mid: row.eid, mine, text, at });
      if (!mine && contact) contact.unread = true;
    }
  } else if (kind === "read") {
    for (const item of user.messages) {
      if (item.mine && item.peer === peer && event.ids.includes(item.mid))
        item.read = true;
    }
  } else if (kind !== "discard") throw Error("Unknown sync event");
  if (event.tag) consumeTag(user, event.tag);
}
export function consumeTag(user, tag) {
  if (!user.link) return;
  user.keys = user.keys.filter((k) => k.public.tag !== tag);
  if (!user.link.spent.includes(tag)) user.link.spent.push(tag);
}
export function messageEvent(m, tag) {
  return {
    kind: "message",
    peer: m.peer,
    mine: m.mine,
    at: m.at,
    text: m.text,
    tag,
  };
}
