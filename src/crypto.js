import { derive, consumeTag, messageEvent, queueEvent } from "./devices.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { CipherSuite, Aes256Gcm, HkdfSha512 } from "@hpke/core";
import { XWing } from "@hpke/hybridkem-x-wing";
import { argon2id } from "hash-wasm";
import {
  encode,
  decode,
  pack,
  sign,
  verify,
  keyFields,
  messageFields,
  uuid,
  utf,
} from "./shared.js";

const suite = new CipherSuite({
  kem: new XWing(),
  kdf: new HkdfSha512(),
  aead: new Aes256Gcm(),
});
const random = (size) => crypto.getRandomValues(new Uint8Array(size));

export function identity(id) {
  const { publicKey, secretKey } = ml_dsa87.keygen();
  return {
    id,
    pk: encode(publicKey),
    sk: encode(secretKey),
    peers: [],
    keys: [],
    messages: [],
  };
}
export async function fingerprint(id, pk) {
  decode(pk, 2592);
  const bytes = await crypto.subtle.digest("SHA-256", pack("identity", id, pk));
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase()
    .match(/.{8}/g)
    .join(" ");
}
export async function prekey(user) {
  const tag = crypto.randomUUID();
  const pair = user.link
    ? await suite.kem.deriveKeyPair(await derive(user, "prekey", tag))
    : await suite.kem.generateKeyPair();
  const key = {
    owner: user.id,
    tag,
    pub: encode(await suite.kem.serializePublicKey(pair.publicKey)),
  };
  return {
    public: { ...key, sig: sign(user.sk, ...keyFields(key)) },
    secret: encode(await suite.kem.serializePrivateKey(pair.privateKey)),
  };
}
function context(m) {
  return pack("hpke", m.from, m.to, m.mid, m.tag);
}
// 0xff cannot start a valid legacy UTF-8 message. Packet headers and random
// padding remain inside the authenticated HPKE ciphertext.
function payload(text, padded) {
  const receipt = typeof text !== "string";
  const data = utf(receipt ? JSON.stringify(text.read) : text);
  if (!padded && !receipt) return data;
  const out = random(padded ? 16000 : 2048);
  out[0] = 255;
  out[1] = receipt ? 2 : 1;
  new DataView(out.buffer).setUint16(2, data.length);
  out.set(data, 4);
  return out;
}
function unpack(pt) {
  const data = new Uint8Array(pt);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  if (data[0] !== 255) return { text: decoder.decode(data) };
  const len = new DataView(pt).getUint16(2);
  if (len > data.length - 4) throw Error("Invalid packet");
  const body = decoder.decode(data.subarray(4, 4 + len));
  if (data[1] === 1) return { text: body };
  if (data[1] !== 2) throw Error("Unknown packet");
  const read = JSON.parse(body);
  if (!Array.isArray(read) || read.length > 32 || !read.every(uuid))
    throw Error("Invalid receipt");
  return { read };
}
export async function seal(user, peer, key, text) {
  if (
    !peer.approved ||
    peer.blocked ||
    key.owner !== peer.id ||
    !uuid(key.tag) ||
    !verify(peer.pk, key.sig, ...keyFields(key))
  )
    throw Error("Untrusted recipient key");
  const recipientPublicKey = await suite.kem.deserializePublicKey(
    decode(key.pub, 1216),
  );
  const m = {
    from: user.id,
    to: peer.id,
    mid: crypto.randomUUID(),
    tag: key.tag,
  };
  const { enc, ct } = await suite.seal(
    { recipientPublicKey, info: context(m) },
    payload(text, user.padded),
  );
  m.enc = encode(enc);
  m.ct = encode(ct);
  return { ...m, sig: sign(user.sk, ...messageFields(m)) };
}
export async function receive(user, peer, m) {
  if (
    !peer?.approved ||
    peer.blocked ||
    peer.id !== m.from ||
    m.to !== user.id ||
    !uuid(m.mid) ||
    !verify(peer.pk, m.sig, ...messageFields(m))
  )
    throw Error("Untrusted sender or modified message");
  const key = user.keys.find((k) => k.public.tag === m.tag);
  if (
    (!key && !user.link) ||
    !uuid(m.tag) ||
    user.link?.spent.includes(m.tag) ||
    user.messages.some((item) => item.mid === m.mid)
  )
    throw Error("Replayed or unknown message");
  const recipientKey = key
    ? await suite.kem.deserializePrivateKey(decode(key.secret, 32))
    : (await suite.kem.deriveKeyPair(await derive(user, "prekey", m.tag)))
        .privateKey;
  const pt = await suite.open(
    { recipientKey, enc: decode(m.enc, 1120), info: context(m) },
    decode(m.ct),
  );
  const { text, read } = unpack(pt);
  if (read) {
    await queueEvent(
      user,
      { kind: "read", peer: peer.id, ids: read, tag: m.tag },
      m.mid,
    );
    consumeTag(user, m.tag);
    user.keys = user.keys.filter((k) => k !== key);
    for (const entry of user.messages) {
      if (entry.mine && entry.peer === peer.id && read.includes(entry.mid))
        entry.read = true;
    }
    return "receipt";
  }
  if (!text.trim() || text.length > 4000) throw Error("Invalid message");
  const entry = {
    peer: peer.id,
    mid: m.mid,
    text,
    at: Date.now(),
    mine: false,
    receiptPending: !!user.receipts,
  };
  await queueEvent(user, messageEvent(entry, m.tag), m.mid);
  consumeTag(user, m.tag);
  user.keys = user.keys.filter((k) => k !== key);
  user.messages.push(entry);
  return "message";
}
export async function vaultKey(pass, salt = encode(random(16))) {
  const raw = await argon2id({
    password: utf(pass),
    salt: decode(salt, 16),
    parallelism: 1,
    iterations: 3,
    memorySize: 65536,
    hashLength: 32,
    outputType: "binary",
  });
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  raw.fill(0);
  return { key, salt };
}
export async function lock(user, vault) {
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: pack("vault", user.id) },
    vault.key,
    utf(JSON.stringify(user)),
  );
  return { iv: encode(iv), salt: vault.salt, data: encode(data) };
}
export async function unlock(id, pass, box) {
  const vault = await vaultKey(pass, box.salt);
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decode(box.iv, 12),
      additionalData: pack("vault", id),
    },
    vault.key,
    decode(box.data),
  );
  return { user: JSON.parse(new TextDecoder().decode(bytes)), vault };
}
