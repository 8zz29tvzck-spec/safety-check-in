// The phones each person is signed in on, and where their notifications go. Only this file reads or writes those two tables (devices, subs).
import { DAY, Problem, json } from './http.js';
import { allowedEndpoint } from './push.js';
import { b64, seal } from './secrets.js';

// Each phone has its own secret, which only that phone holds.
const YEAR = 31536000;
export const setCookie = (secret, age = YEAR) =>
  `__Host-d=${secret}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;
const cookie = req => (req.headers.get('cookie') || '').match(/(?:^|; )__Host-d=([\w-]{43})/)?.[1];
const LABELS = [
  [/iPhone|iPod/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android phone'],
  [/Macintosh/, 'Mac or iPad']
];
const labelOf = req =>
  LABELS.find(([agent]) => agent.test(req.headers.get('user-agent') || ''))?.[1] || 'Computer or other device';

// Who is asking: { person, device, seen }.
export async function signedIn(env, req) {
  const secret = cookie(req);
  if (!secret) return null;
  return env.DB.prepare('SELECT person, seen, token_hash AS device FROM devices WHERE token_hash = ?')
    .bind(await seal(env, `device:${secret}`))
    .first();
}
export async function signIn(env, req, id, now, extra = {}) {
  const secret = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO devices (token_hash, person, created, seen, label) VALUES (?1, ?2, ?3, ?3, ?4)')
    .bind(await seal(env, `device:${secret}`), id, now, labelOf(req))
    .run();
  return json({ ok: true, ...extra }, 200, { 'set-cookie': setCookie(secret) });
}
// A phone in use stays signed in. Renewed once a day.
export async function renew(env, req, me, res, now) {
  if (now - (me.seen || 0) <= DAY || res.headers.has('set-cookie')) return;
  await env.DB.prepare('UPDATE devices SET seen = ?1, label = ?2 WHERE token_hash = ?3')
    .bind(now, labelOf(req), me.device)
    .run();
  res.headers.set('set-cookie', setCookie(cookie(req)));
}
// Signs out phones and stops their notifications. which: SQL that picks rows from devices.
async function signOut(env, me, which, ...values) {
  const theirs = `SELECT token_hash FROM devices WHERE person = ? AND token_hash != ? AND ${which}`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM subs WHERE person = ? AND device IN (${theirs})`).bind(
      me.person,
      me.person,
      me.device,
      ...values
    ),
    env.DB.prepare(`DELETE FROM devices WHERE token_hash IN (${theirs})`).bind(me.person, me.device, ...values)
  ]);
}
export const signOutOthers = (env, me) => signOut(env, me, '1');
export async function signOutOne(env, me, id) {
  const other = await env.DB.prepare('SELECT 1 AS yes FROM devices WHERE rowid = ? AND person = ? AND token_hash != ?')
    .bind(id, me.person, me.device)
    .first();
  if (!other) throw new Problem('Choose one of your other phones.');
  await signOut(env, me, 'rowid = ?', id);
}

export async function subscribe(env, me, { endpoint, keys = {} }, now) {
  if (
    !allowedEndpoint(endpoint, env.TEST_PUSH_ORIGIN) ||
    endpoint.length > 1000 ||
    !/^[\w-]{87}$/.test(keys.p256dh || '') ||
    !/^[\w-]{22}$/.test(keys.auth || '')
  )
    throw new Problem("This browser's notifications are not supported.");
  await env.DB.prepare(
    'INSERT INTO subs (endpoint, person, p256dh, auth, created, device) VALUES (?1, ?5, ?2, ?3, ?4, ?6) ON CONFLICT (endpoint) DO UPDATE SET person = ?5, p256dh = ?2, auth = ?3, created = ?4, device = ?6'
  )
    .bind(endpoint, keys.p256dh, keys.auth, now, me.person, me.device)
    .run();
}
// Every place notifications go, newest first.
export const allSubs = async env =>
  (await env.DB.prepare('SELECT person, endpoint, p256dh, auth FROM subs ORDER BY created DESC').all()).results;
export const dropSub = (env, endpoint) => env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(endpoint).run();

// Everyone whose notifications are on.
export const reachable = async env =>
  new Set((await env.DB.prepare('SELECT DISTINCT person FROM subs').all()).results.map(x => x.person));

// For the screens. linked: this phone's notifications are on.
export async function phonesOf(env, me) {
  const [devices, on, linked] = await Promise.all([
    env.DB.prepare(
      'SELECT rowid AS id, label, seen, token_hash = ?2 AS here FROM devices WHERE person = ?1 ORDER BY here DESC, seen DESC'
    )
      .bind(me.person, me.device)
      .all(),
    reachable(env),
    env.DB.prepare('SELECT 1 AS yes FROM subs WHERE person = ? AND device = ?').bind(me.person, me.device).first()
  ]);
  return {
    devices: devices.results.map(x => ({ id: x.id, label: x.label || 'Phone', seen: x.seen || 0, here: !!x.here })),
    reachable: on,
    linked: !!linked
  };
}

export const forgetPhones = (env, id) =>
  ['devices', 'subs'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE person = ?`).bind(id));
// A sign-in ends a year after it was last used, unless it still gets notifications: a contact may never need to open the app.
export const unusedPhones = (env, now) => [
  env.DB.prepare(
    'DELETE FROM devices WHERE COALESCE(seen, created) < ? AND token_hash NOT IN (SELECT device FROM subs WHERE device IS NOT NULL)'
  ).bind(now - 366 * DAY)
];
