// Web push: encrypts a message for one phone (RFC 8291) and signs the request (RFC 8292).
const enc = new TextEncoder();
export const b64 = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
async function hkdf(salt, key, info, length) {
  const k = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, length * 8));
}

const HOSTS = [
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/
];
export function allowedEndpoint(url, extra) {
  try {
    const u = new URL(url);
    return (
      extra === u.origin || (u.protocol === 'https:' && !u.port && !u.username && HOSTS.some(h => h.test(u.hostname)))
    );
  } catch {
    return false;
  }
}

export async function encrypt(text, sub) {
  const theirs = unb64(sub.p256dh),
    salt = crypto.getRandomValues(new Uint8Array(16)),
    curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const pub = await crypto.subtle.importKey('raw', theirs, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey(
    'raw',
    await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16),
    'AES-GCM',
    false,
    ['encrypt']
  );
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2])))
  );
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

export async function signToken(audience, subject, jwk, now) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = o => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(now / 1000) + 43200, sub: subject })}`;
  return `${head}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)))}`;
}
export const publicKey = jwk => b64(join(new Uint8Array([4]), unb64(jwk.x), unb64(jwk.y)));
