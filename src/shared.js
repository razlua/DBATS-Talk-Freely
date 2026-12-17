import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";

export const utf = (value) => new TextEncoder().encode(value);
export const encode = (bytes) => {
  const b = new Uint8Array(bytes);
  let str = "";
  for (let i = 0; i < b.length; i += 8192)
    str += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(str);
};
export function decode(s, n) {
  if (typeof s !== "string") throw Error("Invalid encoding");
  const b = Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
  if ((n !== undefined && b.length !== n) || encode(b) !== s)
    throw Error("Invalid encoding");
  return b;
}
export const validId = (id) =>
  typeof id === "string" && /^[a-z0-9][a-z0-9_-]{2,23}$/.test(id);
export const uuid = (id) =>
  typeof id === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    id,
  );
export const pack = (...args) => utf(JSON.stringify(["DBATSF/1", ...args]));
export const sign = (key, ...args) =>
  encode(dsa.sign(pack(...args), decode(key, 4896)));
export function verify(pub, sig, ...args) {
  try {
    return dsa.verify(decode(sig, 4627), pack(...args), decode(pub, 2592));
  } catch {
    return false;
  }
}
export const requestFields = (r) => [
  "request",
  r.id,
  r.op,
  r.nonce,
  r.ts,
  r.data,
];
export const keyFields = (k) => ["prekey", k.owner, k.tag, k.pub];
export const messageFields = (m) => [
  "message",
  m.from,
  m.to,
  m.mid,
  m.tag,
  m.enc,
  m.ct,
];
export function signedRequest(
  user,
  op,
  data = {},
  nonce = crypto.randomUUID(),
) {
  const r = {
    id: user.id,
    op,
    data,
    nonce,
    ts: Date.now(),
  };
  return { ...r, sig: sign(user.sk, ...requestFields(r)) };
}
