// Scrambles everything before it leaves the phone (AES-256-GCM). The recovery code is the only way to read it again; GitHub never sees the code.
// The laptop does the same in Finance Master/vault.py. Change both together, or neither can read the other.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, so nothing is easily misread
const te = new TextEncoder();
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class VaultError extends Error {
  constructor(message) { super(message); this.kind = 'code'; }
}

async function tail(body) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(`ledger-code|${body}`)));
  return [...d.slice(0, 4)].map((b) => ABC[b & 31]).join('');
}

/** A new recovery code: 26 random characters (130 bits) and 4 that catch typing mistakes, in groups of 5. */
export async function newCode() {
  const body = [...crypto.getRandomValues(new Uint8Array(26))].map((b) => ABC[b & 31]).join('');
  return (body + await tail(body)).match(/.{5}/g).join('-');
}

/** Turns a typed code into the key. The key can be used by this app but not read out of it. */
export async function keyFrom(typed) {
  const code = String(typed).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const body = code.slice(0, 26);
  if (code.length !== 30 || code.slice(26) !== await tail(body)) throw new VaultError('That code is not right. Check it for a missed or mistyped character');
  const base = await crypto.subtle.importKey('raw', te.encode(body), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('ec-ledger'), info: te.encode('ledger-data v2') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** name is where the file lives. It is sealed in too, so one file cannot be passed off as another. */
export async function seal(key, name, value, iv = crypto.getRandomValues(new Uint8Array(12))) {
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(name) }, key, te.encode(JSON.stringify(value)));
  return { v: 2, iv: b64(iv), data: b64(new Uint8Array(data)) };
}

export async function unseal(key, name, box) {
  try {
    if (box.v !== 2) throw new Error();
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: te.encode(name) }, key, unb64(box.data));
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new VaultError('Stored data could not be opened with this phone’s code, so nothing was changed');
  }
}
