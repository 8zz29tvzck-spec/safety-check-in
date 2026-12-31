// Keyed hashes, and bytes written as text.
export const b64 = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export async function seal(env, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
// Takes as long whether or not they match, so the time taken gives nothing away.
export function same(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return !d;
}

// A contact's link names one contact and one alert, and is signed so it can't be guessed.
export async function linkFor(env, owner, contact, run) {
  const id = `${owner}.${contact}.${run}`;
  return `/c#${id}.${await seal(env, `contact:${id}`)}`;
}
export async function readLink(env, text) {
  const [owner, contact, run, signature] = String(text || '').split('.');
  if (!signature || !same(signature, await seal(env, `contact:${owner}.${contact}.${run}`))) return null;
  return { owner: +owner, contact: +contact, run: +run };
}
