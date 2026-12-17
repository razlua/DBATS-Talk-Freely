import { encode, decode, pack, utf, uuid, validId } from "./shared.js";

export function roomSecret() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}
async function roomKey(secret) {
  return crypto.subtle.importKey("raw", decode(secret, 32), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
function params(iv, author, mid) {
  if (!validId(author) || !uuid(mid)) throw Error("Invalid post metadata");
  return {
    name: "AES-GCM",
    iv,
    additionalData: pack("LurkChat/room/1", author, mid),
  };
}
export async function encryptPost(secret, author, mid, text) {
  const data = utf(text);
  if (!text.trim() || data.length > 340)
    throw Error(
      "Keep the post under 341 UTF-8 bytes. Emoji can use several bytes.",
    );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    params(iv, author, mid),
    await roomKey(secret),
    data,
  );
  return "LC1." + encode(iv) + "." + encode(ct);
}
export async function decryptPost(secret, post) {
  const [version, iv, ct, ...extra] = post.body.split(".");
  if (version !== "LC1" || extra.length) throw Error("Unknown post format");
  const data = await crypto.subtle.decrypt(
    params(decode(iv, 12), post.author, post.mid),
    await roomKey(secret),
    decode(ct),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(data);
}
