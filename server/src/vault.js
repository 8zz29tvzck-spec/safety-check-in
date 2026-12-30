// Private details, locked before they are saved.
import { b64, unb64 } from './secrets.js';

// Emergency details, notes and trip plans are encrypted before they are saved.
export const LIMITS = { phone: 20, addr: 160, med: 300, access: 200, care: 300 };
const vault = async env =>
  crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`details:${env.APP_SECRET}`)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt']
  );
async function openDetails(env, text) {
  const saved = JSON.parse(text || 'null');
  if (!saved) return {};
  return JSON.parse(
    new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(saved.iv) }, await vault(env), unb64(saved.data))
    )
  );
}
// Details that can't be read must not stop an alert from being seen or answered, so they count as empty, and the person is asked to add them again.
export async function readDetails(env, { id, details }) {
  try {
    return await openDetails(env, details);
  } catch (e) {
    console.error(id, 'details', e.stack || e);
    return { lost: true };
  }
}
export async function sealDetails(env, d) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    data = b64(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await vault(env),
        new TextEncoder().encode(JSON.stringify(d))
      )
    );
  return JSON.stringify({ iv: b64(iv), data });
}
