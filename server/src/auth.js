// PINs and codes, and the limit on wrong tries.
import { HOUR, MIN, Problem } from './http.js';
import { addEvent, pinOf, setPin } from './people.js';
import { same, seal } from './secrets.js';

// Too many wrong tries lock that secret for five minutes. A try is counted before it is checked, in one step, so tries sent together are all counted.
// Counts are kept for an hour after the last try, and a right answer clears them.
export async function tryLock(env, name, now, most, test, wrong) {
  const k = `try:${name}`;
  const f = JSON.parse(
    await env.DB.prepare(
      `INSERT INTO meta (k, v) VALUES (?1, json_object('n', 1, 'until', 0, 'at', ?2)) ON CONFLICT (k) DO UPDATE SET v = (
    SELECT json_object('n', n, 'until', CASE WHEN old > ?2 THEN old WHEN n >= ?3 THEN ?2 + ${5 * MIN} ELSE 0 END, 'at', ?2) FROM (
      SELECT json_extract(meta.v, '$.until') AS old, CASE WHEN json_extract(meta.v, '$.until') BETWEEN 1 AND ?2 OR json_extract(meta.v, '$.at') < ?2 - ${HOUR} THEN 1 ELSE json_extract(meta.v, '$.n') + 1 END AS n)) RETURNING v`
    )
      .bind(k, now, most)
      .first('v')
  );
  if (f.n > most)
    throw new Problem(`Too many wrong tries. Try again in ${Math.ceil((f.until - now) / MIN)} minutes.`, 429);
  const found = await test();
  if (!found) throw new Problem(wrong, 403);
  await env.DB.prepare('DELETE FROM meta WHERE k = ?').bind(k).run();
  return found;
}
export const forgetTries = (env, now) =>
  env.DB.prepare("DELETE FROM meta WHERE k LIKE 'try:%' AND json_extract(v, '$.at') < ?")
    .bind(now - HOUR)
    .run();
// Wrong codes are counted for each place they come from, so nobody can lock everyone else out. One home usually shares the first half of an IPv6 address.
export async function placeOf(env, req) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  return (await seal(env, `place:${ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip}`)).slice(0, 22);
}

// The first account's PIN was saved before there were others, so it has no number in it.
const pinSeal = (env, id, pin) => seal(env, id === 1 ? `pin:${pin}` : `pin:${id}:${pin}`);
export const goodPin = pin => {
  if (!/^\d{4,6}$/.test(pin || '')) throw new Problem('Choose a PIN of 4 to 6 digits.');
};
export const checkPin = (env, id, pin, now) =>
  tryLock(
    env,
    `pin${id}`,
    now,
    5,
    async () => same((await pinOf(env, id)) || '', await pinSeal(env, id, String(pin || ''))),
    'That PIN is not right.'
  );
export const savePin = async (env, id, pin) => setPin(env, id, await pinSeal(env, id, pin));
export async function changePin(env, id, old, next, now) {
  goodPin(next);
  await checkPin(env, id, old, now);
  await savePin(env, id, next);
  await addEvent(env, id, now, 'PIN changed');
}

// Sign-in and invitation codes are saved only as keyed hashes.
const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
export const newCode = () =>
  [...crypto.getRandomValues(new Uint8Array(10))].map(x => LETTERS[x % LETTERS.length]).join('');
export const showCode = c => `${c.slice(0, 5)}-${c.slice(5)}`;
export const codeSeal = (env, code) =>
  seal(
    env,
    `code:${String(code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')}`
  );
