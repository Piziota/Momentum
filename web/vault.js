// PIN protection for documents. The PIN never leaves memory: it turns into an
// AES key, and only what that key encrypts is saved.
//
// Format, which the Mac app must read and write the same way:
//   cipher = { v: 1, kdf: 'PBKDF2-SHA256', iter, salt, iv, data }   (base64 strings)
//   key    = PBKDF2-HMAC-SHA256(PIN as UTF-8, salt [16 bytes], iter) -> 32 bytes
//   data   = AES-256-GCM(key, iv [12 bytes], text as UTF-8, additional data =
//            the document id as UTF-8), ciphertext followed by the 16-byte tag.
//
// A 4-digit PIN has 10,000 values. The slow key derivation makes guessing
// take hours instead of moments for someone who copies the file, which keeps
// out a curious person, not a determined one.

const ITERATIONS = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const isPin = (s) => /^\d{4}$/.test(s);

async function deriveKey(pin, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function encrypt(key, salt, iterations, text, docId) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(docId) },
    key, enc.encode(text));
  return { v: 1, kdf: 'PBKDF2-SHA256', iter: iterations, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
}

/** Protects a document for the first time, with a fresh salt. */
export async function protect(pin, text, docId) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(pin, salt, ITERATIONS);
  return { key, cipher: await encrypt(key, salt, ITERATIONS, text, docId) };
}

/** Saves new text under a key already unlocked. Same salt, new IV every time. */
export function reseal(key, cipher, text, docId) {
  return encrypt(key, fromB64(cipher.salt), cipher.iter, text, docId);
}

/** Resolves to { key, text }, or null when the PIN is wrong. */
export async function unlock(pin, cipher, docId) {
  const key = await deriveKey(pin, fromB64(cipher.salt), cipher.iter);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(cipher.iv), additionalData: enc.encode(docId) },
      key, fromB64(cipher.data));
    return { key, text: dec.decode(plain) };
  } catch {
    return null;
  }
}
