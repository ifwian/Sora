// Vault encryption (Web Crypto). The server only ever stores ciphertext.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const aes = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, use);

async function kek(secret, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function wrap(raw, secret) {
  const salt = rand(16), iv = rand(12);
  return { salt: b64(salt), iv: b64(iv), key: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(secret, salt), raw)) };
}
const unwrap = async (w, secret) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(w.iv) }, await kek(secret, un(w.salt)), un(w.key)));

/** Uniformly random string from an alphabet (rejection sampling, no modulo bias). */
export function randomText(length, alphabet) {
  const limit = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < length) for (const b of rand(length)) if (b < limit && out.length < length) out += alphabet[b % alphabet.length];
  return out;
}
export const recoveryCode = () => randomText(20, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789').match(/.{4}/g).join('-');

/** New vault, or (with `raw`) new password and recovery code for the same data key. */
export async function createVault(password, raw = rand(32)) {
  const code = recoveryCode();
  return { meta: { password: await wrap(raw, password), recovery: await wrap(raw, code) }, code, raw };
}
/** Returns the raw data key, or throws if the password / recovery code is wrong. */
export const openVault = (meta, secret, useRecovery) =>
  useRecovery ? unwrap(meta.recovery, secret.trim().toUpperCase()) : unwrap(meta.password, secret);
export async function seal(raw, value) {
  const iv = rand(12);
  return { iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(raw, ['encrypt']), enc.encode(JSON.stringify(value)))) };
}
export const unseal = async (raw, row) =>
  JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(row.iv) }, await aes(raw, ['decrypt']), un(row.data))));
