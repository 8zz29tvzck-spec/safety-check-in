// Messages waiting to go, and the ones that went. Only this file reads or writes that table (outbox).
import { DAY, MIN } from './http.js';
import { getMeta, setMeta } from './meta.js';
import { allSubs, dropSub } from './phones.js';
import { encrypt, publicKey, signToken } from './push.js';
import { linkFor } from './secrets.js';

// Push services ask who is sending, in case something goes wrong. Nothing is fetched from here.
const ABOUT = 'https://8zz29tvzck-spec.github.io',
  KEEP_TRYING = 120 * MIN;

// The next two are part of saving a person's state (people.js), so messages and state are saved together or not at all.
// guard: SQL that is true only if that save won.
// what: { run } stops what is waiting for one alert, except its all clear unless { all }. { person } stops everything on its way to someone who has left.
export const cancelling = (env, owner, what, guard, writer) =>
  env.DB.prepare(
    `UPDATE outbox SET status = 'cancelled' WHERE status = 'pending' AND owner = ? AND ${what.person ? 'person' : 'run'} = ? ${what.person || what.all ? '' : "AND kind NOT IN ('clear', 'clearBy')"} AND ${guard}`
  ).bind(owner, what.person || what.run, writer);
export async function adding(env, owner, m, now, guard, writer) {
  // A pretend contact's message goes to the user, marked TEST. A real contact's goes to their own phone.
  const pretend = m.to === 'contact' && !m.person,
    title = pretend
      ? `TEST, ${m.by === 'app' ? 'app message' : 'text'} to ${m.who}: ${m.title}`
      : m.person && m.quick
        ? `TEST: ${m.title}`
        : m.title,
    link = m.to === 'contact' ? await linkFor(env, owner, m.contact, m.run) : '/';
  return env.DB.prepare(
    `INSERT OR IGNORE INTO outbox (id, owner, person, run, kind, title, body, link, created, next_try) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`
  ).bind(owner * 1e6 + m.id, owner, m.person || owner, m.run, m.kind, title, m.body, link, now, now, writer);
}
// About a fault, not from the rules, at most once a day. These count down from -1, because every other number belongs to a real message.
export const tellOnce = (env, person, run, [title, body], now) =>
  env.DB.prepare(
    `INSERT INTO outbox (id, owner, person, run, kind, title, body, link, created, next_try)
  SELECT MIN(0, COALESCE((SELECT MIN(id) FROM outbox), 0)) - 1, ?1, ?1, ?2, 'stuck', ?3, ?4, '/', ?5, ?5 WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE person = ?1 AND kind = 'stuck' AND run = ?2 AND created > ?5 - ${DAY})`
  )
    .bind(person, run, title, body, now)
    .run();

// The newest messages to this person, and about them.
export async function messagesOf(env, id) {
  const newest = who =>
    `SELECT id FROM (SELECT id FROM outbox WHERE ${who} = ?1 AND status != 'cancelled' ORDER BY created DESC, id DESC LIMIT 40)`;
  return (
    await env.DB.prepare(
      `SELECT person, title, body, link, status, tries, error, created, sent_at FROM outbox WHERE id IN (${newest('owner')} UNION ${newest('person')}) ORDER BY created DESC, id DESC LIMIT 40`
    )
      .bind(id)
      .all()
  ).results;
}
// Why an alert ended, from the last all clear sent for it, or null. Undoing one replaces it.
export async function allClear(env, owner, run) {
  const last = await env.DB.prepare(
    "SELECT kind, body, created FROM outbox WHERE owner = ? AND run = ? AND kind IN ('clear', 'clearBy', 'reopened') ORDER BY id DESC LIMIT 1"
  )
    .bind(owner, run)
    .first();
  return last && last.kind !== 'reopened' ? { text: last.body, at: last.created } : null;
}

async function token(env, audience, now) {
  const k = `jwt:${audience}`,
    saved = JSON.parse((await getMeta(env, k)) || 'null');
  if (saved && saved.until > now) return saved.jwt;
  const jwt = await signToken(audience, ABOUT, JSON.parse(env.VAPID_KEY), now);
  await setMeta(env, k, JSON.stringify({ jwt, until: now + 360 * MIN }));
  return jwt;
}

async function sendOne(env, sub, message, now) {
  const audience = new URL(sub.endpoint).origin,
    key = publicKey(JSON.parse(env.VAPID_KEY));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      ttl: '3600',
      urgency: 'high',
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      authorization: `vapid t=${await token(env, audience, now)}, k=${key}`
    },
    body: await encrypt(JSON.stringify(message), sub)
  });
  if (res.ok) return;
  const why = (await res.text()).slice(0, 200);
  if (res.status === 404 || res.status === 410) await dropSub(env, sub.endpoint);
  throw new Error(`Push service said ${res.status} ${why}`);
}

// Each message is claimed before it is sent. If the server stops part way, it becomes due again a minute later.
export async function flush(env, now) {
  await env.DB.prepare("UPDATE outbox SET status = 'failed' WHERE status = 'pending' AND created < ?")
    .bind(now - KEEP_TRYING)
    .run();
  const due = (
    await env.DB.prepare(
      "SELECT id, person FROM outbox WHERE status = 'pending' AND next_try <= ? ORDER BY tries, created, id LIMIT 8"
    )
      .bind(now)
      .all()
  ).results;
  if (!due.length) return;
  const all = await allSubs(env);
  // Each person's messages go in order. Different people's go at the same time, so one slow phone holds up nobody else.
  // Three people with two phones each is the most connections Cloudflare allows at once.
  const people = [...new Set(due.map(m => m.person))];
  await Promise.all(
    [1, 2, 3].map(async () => {
      for (let p; (p = people.shift()) !== undefined;)
        for (const m of due)
          if (m.person === p)
            try {
              await deliver(env, m.id, all.filter(x => x.person === p).slice(0, 2), now);
            } catch (e) {
              console.error(m.id, e.stack || e);
            }
    })
  );
}
async function deliver(env, id, subs, now) {
  const m = await env.DB.prepare(
    "UPDATE outbox SET tries = tries + 1, error = NULL, next_try = ?1 + 60000 * MIN(tries + 1, 5) - 5000 WHERE id = ?2 AND status = 'pending' AND next_try <= ?1 RETURNING *"
  )
    .bind(now, id)
    .first();
  if (!m) return;
  const tries = await Promise.allSettled(
    subs.map(sub => sendOne(env, sub, { id: m.id, title: m.title, body: m.body, link: m.link }, now))
  );
  if (tries.some(t => t.status === 'fulfilled'))
    return env.DB.prepare(
      "UPDATE outbox SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'pending'"
    )
      .bind(now, id)
      .run();
  const error = tries.length
    ? String(tries.at(-1).reason?.message || tries.at(-1).reason)
    : 'No phone has notifications turned on';
  await env.DB.prepare('UPDATE outbox SET error = ? WHERE id = ?').bind(error.slice(0, 300), id).run();
}

// Messages still on their way to other people are kept until they are sent or two hours old.
export const forgetMessages = (env, id) =>
  ['person', "status != 'pending' AND owner"].map(who =>
    env.DB.prepare(`DELETE FROM outbox WHERE ${who} = ?`).bind(id)
  );
export const oldMessages = (env, old, now) => [
  env.DB.prepare("DELETE FROM outbox WHERE created < ? AND status != 'pending'").bind(old),
  env.DB.prepare("DELETE FROM meta WHERE k LIKE 'jwt:%' AND json_extract(v, '$.until') < ?").bind(now)
];
