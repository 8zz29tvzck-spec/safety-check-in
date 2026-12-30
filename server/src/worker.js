import { TIMING, UPDATES, actions as rules, clockText, goodZone, isLive, nextDue, open, unopened } from './rules.js';
import {
  MOST_CONTACTS,
  actions,
  advanceAll,
  anyLive,
  between,
  blank,
  nextStep,
  onRun,
  planFor,
  planNeeded,
  running,
  trackOf
} from './tracks.js';
import { allowedEndpoint, b64, encrypt, publicKey, signToken } from './push.js';
import app from './app.html';
import contact from './contact.html';
import css from './style.css';
import appJs from './app.client.js';
import contactJs from './contact.client.js';
import sw from './sw.client.js';

const MOST_PEOPLE = 10,
  INVITE_DAYS = 7;
const MIN = 60000,
  KEEP_TRYING = 120 * MIN,
  SITE = 'https://8zz29tvzck-spec.github.io';
const MANIFEST = JSON.stringify({
  name: 'If I Go Quiet private test',
  short_name: 'If I Go Quiet',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#CDE8E4',
  theme_color: '#CDE8E4',
  icons: [192, 512].map(n => ({ src: `${SITE}/safety-check-in/icons/${n}.png`, sizes: `${n}x${n}`, type: 'image/png' }))
});
const FILES = {
  '/': [app, 'text/html'],
  '/join': [app, 'text/html'],
  '/c': [contact, 'text/html'],
  '/style.css': [css, 'text/css'],
  '/app.js': [appJs, 'text/javascript'],
  '/contact.js': [contactJs, 'text/javascript'],
  '/sw.js': [sw, 'text/javascript'],
  '/manifest.webmanifest': [MANIFEST, 'application/manifest+json']
};
const HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
  'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src ${SITE}; img-src 'self' ${SITE}; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
};
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...HEADERS, 'content-type': 'application/json', ...headers }
  });
class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function seal(env, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
function same(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return !d;
}
const getMeta = (env, k) => env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first('v');
const setMeta = (env, k, v) =>
  env.DB.prepare('INSERT INTO meta (k, v) VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2')
    .bind(k, String(v))
    .run();

// Too many wrong tries lock that secret for five minutes. A try is counted before it is checked, in one step, so tries sent together are all counted.
// Counts are kept for an hour after the last try, and a right answer clears them.
const HOUR = 60 * MIN;
async function tryLock(env, name, now, most, test, wrong) {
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
const forgetTries = (env, now) =>
  env.DB.prepare("DELETE FROM meta WHERE k LIKE 'try:%' AND json_extract(v, '$.at') < ?")
    .bind(now - HOUR)
    .run();
// Once a day, deletes what nobody needs any more. A phone's sign-in ends a year after it was last used, unless it still gets notifications: a contact may never need to open the app.
const DAY = 24 * HOUR,
  KEEP_DAYS = 30;
async function cleanUp(env, now) {
  if (now - (+(await getMeta(env, 'last_clean')) || 0) < DAY) return;
  const old = now - KEEP_DAYS * DAY;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM outbox WHERE created < ? AND status != 'pending'").bind(old),
    env.DB.prepare('DELETE FROM events WHERE at < ?').bind(old),
    env.DB.prepare('DELETE FROM invites WHERE created < ?').bind(old),
    env.DB.prepare(
      'DELETE FROM devices WHERE COALESCE(seen, created) < ? AND token_hash NOT IN (SELECT device FROM subs WHERE device IS NOT NULL)'
    ).bind(now - 366 * DAY),
    env.DB.prepare("DELETE FROM meta WHERE k LIKE 'jwt:%' AND json_extract(v, '$.until') < ?").bind(now)
  ]);
  await setMeta(env, 'last_clean', now);
}
// Wrong codes are counted for each place they come from, so nobody can lock everyone else out. One home usually shares the first half of an IPv6 address.
async function placeOf(env, req) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  return (await seal(env, `place:${ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip}`)).slice(0, 22);
}
// The first account's PIN was saved before there were others, so it has no number in it.
const pinSeal = (env, id, pin) => seal(env, id === 1 ? `pin:${pin}` : `pin:${id}:${pin}`);
const checkPin = (env, id, pin, now) =>
  tryLock(
    env,
    `pin${id}`,
    now,
    5,
    async () =>
      same(
        (await env.DB.prepare('SELECT pin FROM people WHERE id = ?').bind(id).first('pin')) || '',
        await pinSeal(env, id, String(pin || ''))
      ),
    'That PIN is not right.'
  );
const goodPin = pin => {
  if (!/^\d{4,6}$/.test(pin || '')) throw new Problem('Choose a PIN of 4 to 6 digits.');
};

// Sign-in and invitation codes are saved only as keyed hashes.
const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map(x => LETTERS[x % LETTERS.length]).join('');
const showCode = c => `${c.slice(0, 5)}-${c.slice(5)}`;
const codeSeal = (env, code) =>
  seal(
    env,
    `code:${String(code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')}`
  );
const findCode = (env, code, now, place) =>
  tryLock(
    env,
    `code:${place}`,
    now,
    20,
    async () => {
      const hash = await codeSeal(env, code);
      const [person, invite, first, any] = await Promise.all([
        env.DB.prepare('SELECT id, name FROM people WHERE code = ?').bind(hash).first(),
        env.DB.prepare(
          "SELECT i.id, i.owner, i.name, i.status, p.name AS sender FROM invites i JOIN people p ON p.id = i.owner WHERE i.code = ? AND i.status IN ('sent', 'agreed') AND i.created > ?"
        )
          .bind(hash, now - INVITE_DAYS * 1440 * MIN)
          .first(),
        getMeta(env, 'code'),
        env.DB.prepare('SELECT 1 AS yes FROM people LIMIT 1').first()
      ]);
      return person
        ? { kind: 'person', ...person }
        : invite
          ? { kind: 'invite', ...invite }
          : !any && first && same(first, hash)
            ? { kind: 'first', hash }
            : null;
    },
    'That code is not right, or it has run out.'
  );

// Emergency details, notes and trip plans are encrypted before they are saved.
const LIMITS = { phone: 20, addr: 160, med: 300, access: 200, care: 300 };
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
  const raw = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return JSON.parse(
    new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(saved.iv) }, await vault(env), raw(saved.data))
    )
  );
}
// Details that can't be read must not stop an alert from being seen or answered, so they count as empty, and the person is asked to add them again.
async function readDetails(env, { id, details }) {
  try {
    return await openDetails(env, details);
  } catch (e) {
    console.error(id, 'details', e.stack || e);
    return { lost: true };
  }
}
async function sealDetails(env, d) {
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

// One person's record. If it is damaged, only they are affected.
function readState({ id, state }) {
  try {
    const s = JSON.parse(state);
    if (!Array.isArray(s.contacts)) throw new Error('No contacts list');
    return s;
  } catch (e) {
    console.error(id, 'state', e.stack || e);
    return null;
  }
}
async function load(env, id) {
  const row = await env.DB.prepare('SELECT id, state, version, details, failed, seen FROM people WHERE id = ?')
    .bind(id)
    .first();
  if (!row) return null;
  const state = readState(row);
  if (!state)
    throw new Problem(
      "These saved check-ins can't be read, so nobody will be alerted by them. Tell whoever runs this test. If someone may need help, call them.",
      409
    );
  return { ...row, state };
}

async function linkFor(env, owner, contact, run) {
  const id = `${owner}.${contact}.${run}`;
  return `/c#${id}.${await seal(env, `contact:${id}`)}`;
}

// Saves the new state, private details and messages together, and only if nobody else changed them first.
async function save(env, before, s, out, now, details = before.details) {
  const { id } = before,
    writer = crypto.randomUUID(),
    guard = `EXISTS (SELECT 1 FROM people WHERE id = ${+id} AND writer = ?)`,
    work = [],
    due = nextStep(s);
  work.push(
    env.DB.prepare(
      'UPDATE people SET state = ?, details = ?, version = version + 1, writer = ?, next_at = ?, failed = ? WHERE id = ? AND version = ?'
    ).bind(
      JSON.stringify(s),
      details,
      writer,
      due < Infinity ? due : null,
      due > now ? null : before.failed,
      id,
      before.version
    )
  );
  for (const c of [].concat(out.cancel || []))
    work.push(
      env.DB.prepare(
        `UPDATE outbox SET status = 'cancelled' WHERE status = 'pending' AND owner = ? AND run = ? ${c.all ? '' : "AND kind NOT IN ('clear', 'clearBy')"} AND ${guard}`
      ).bind(id, c.run, writer)
    );
  for (const m of out.messages || []) {
    // A pretend contact's message goes to the user, marked TEST. A real contact's goes to their own phone.
    const pretend = m.to === 'contact' && !m.person,
      title = pretend
        ? `TEST, ${m.by === 'app' ? 'app message' : 'text'} to ${m.who}: ${m.title}`
        : m.person && m.quick
          ? `TEST: ${m.title}`
          : m.title;
    work.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO outbox (id, owner, person, run, kind, title, body, link, created, next_try) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`
      ).bind(
        id * 1e6 + m.id,
        id,
        m.person || id,
        m.run,
        m.kind,
        title,
        m.body,
        m.to === 'contact' ? await linkFor(env, id, m.contact, m.run) : '/',
        now,
        now,
        writer
      )
    );
  }
  for (const e of out.events || [])
    work.push(
      env.DB.prepare(`INSERT INTO events (person, at, text) SELECT ?, ?, ? WHERE ${guard}`).bind(id, now, e, writer)
    );
  const done = await env.DB.batch(work);
  return done[0].meta.changes === 1;
}

// step changes the state. edit, if given, changes the private details in the same save.
async function change(env, id, now, step, edit) {
  for (let i = 0; i < 10; i++) {
    const before = await load(env, id);
    if (!before) throw new Problem('That account no longer exists.', 409);
    const s = structuredClone(before.state),
      out = step(s);
    if (!out) return null;
    if (out.error) throw new Problem(out.error, 409);
    const after = out.state || s;
    let sealed;
    if (edit) {
      const details = await readDetails(env, before),
        was = JSON.stringify(details);
      edit(details, after, before.state);
      if (JSON.stringify(details) !== was) sealed = await sealDetails(env, details);
    }
    if (await save(env, before, after, out, now, sealed)) return out;
  }
  throw new Problem('The server is busy. Try again.', 503);
}
const changeDetails = (env, id, now, edit) => change(env, id, now, () => ({}), edit);

// The app names each change, so it can safely send one again when it doesn't hear back.
const seenBefore = (s, key) => !!key && !!s.keys?.includes(key);
function once(s, key, step) {
  if (seenBefore(s, key)) return null;
  const out = step();
  if (typeof key === 'string' && key && key.length <= 64 && out && !out.error)
    s.keys = [...(s.keys || []), key].slice(-20);
  return out;
}

async function tick(env, now) {
  const due = (
    await env.DB.prepare('SELECT id FROM people WHERE next_at <= ? ORDER BY next_at LIMIT ?')
      .bind(now, MOST_PEOPLE * 2)
      .all()
  ).results;
  // One person's problem must not stop anyone else's alerts.
  for (const { id } of due)
    try {
      await change(env, id, now, s => (nextStep(s) <= now ? advanceAll(s, now) : null));
    } catch (e) {
      console.error(id, e.stack || e);
      await failing(env, id, now).catch(x => console.error(id, x.stack || x));
    }
  await flush(env, now);
}
// Notes when a person's checks began to fail. The next good save clears it. If it lasts, they and whoever runs the server (the first account) are told once a day.
const FAILING_FOR = 3 * MIN;
async function failing(env, id, now) {
  const since = await env.DB.prepare('UPDATE people SET failed = COALESCE(failed, ?) WHERE id = ? RETURNING failed')
    .bind(now, id)
    .first('failed');
  if (since == null || now - since < FAILING_FOR) return;
  const runner = await env.DB.prepare('SELECT MIN(id) AS id FROM people').first('id');
  const tell = {
    [runner]: [
      "One person's check-ins are not working",
      `The checks for account ${id} are failing, so nobody will be alerted for them. The server's log says why.`
    ],
    [id]: [
      'Your check-ins are not working',
      "The server can't run your checks, so nobody will be alerted for you. Tell someone you trust another way to reach you."
    ]
  };
  for (const [person, [title, body]] of Object.entries(tell)) await tellOnce(env, +person, -id, title, body, now);
}
// These messages count down from -1, because every other number belongs to a real message (see save).
const tellOnce = (env, person, run, title, body, now) =>
  env.DB.prepare(
    `INSERT INTO outbox (id, owner, person, run, kind, title, body, link, created, next_try)
  SELECT MIN(0, COALESCE((SELECT MIN(id) FROM outbox), 0)) - 1, ?1, ?1, ?2, 'stuck', ?3, ?4, '/', ?5, ?5 WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE person = ?1 AND kind = 'stuck' AND run = ?2 AND created > ?5 - ${DAY})`
  )
    .bind(person, run, title, body, now)
    .run();

async function token(env, audience, now) {
  const k = `jwt:${audience}`,
    saved = JSON.parse((await getMeta(env, k)) || 'null');
  if (saved && saved.until > now) return saved.jwt;
  const jwt = await signToken(audience, SITE, JSON.parse(env.VAPID_KEY), now);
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
  if (res.status === 404 || res.status === 410)
    await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(sub.endpoint).run();
  throw new Error(`Push service said ${res.status} ${why}`);
}

// Each message is claimed before it is sent. If the server stops part way, it becomes due again a minute later.
async function flush(env, now) {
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
  const all = (await env.DB.prepare('SELECT person, endpoint, p256dh, auth FROM subs ORDER BY created DESC').all())
    .results;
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

const cookie = req => (req.headers.get('cookie') || '').match(/(?:^|; )__Host-d=([\w-]{43})/)?.[1];
async function signedIn(env, req) {
  const secret = cookie(req);
  return secret
    ? env.DB.prepare('SELECT person, seen, token_hash AS device FROM devices WHERE token_hash = ?')
        .bind(await seal(env, `device:${secret}`))
        .first()
    : null;
}

const SHOWN = ['phase', 'due', 'base', 'alertAt', 'pausedUntil', 'quick', 'sos', 'next'];
function showTrack(s, t) {
  const live = isLive(t);
  return {
    ...Object.fromEntries(SHOWN.map(k => [k, t[k]])),
    live,
    moved: !!t.base && t.base !== t.due,
    first: s.contacts[0]?.name || '',
    told: live
      ? t.told.map(i => ({
          name: s.contacts[i].name,
          state: t.handler === i ? 'handling' : t.cant.includes(i) ? 'cant' : t.opened.includes(i) ? 'opened' : 'told'
        }))
      : [],
    handler: live && t.handler >= 0 ? s.contacts[t.handler].name : ''
  };
}
// When this person's checks began to fail, or 0. One bad minute doesn't count.
const stuckSince = (row, now) => (row.failed && now - row.failed >= FAILING_FOR ? row.failed : 0);
async function view(env, { person: id, device }, now) {
  const [row, last, events, msgs, subs, people, invites, devices, link] = await Promise.all([
    load(env, id),
    getMeta(env, 'last_run'),
    env.DB.prepare('SELECT at, text FROM events WHERE person = ? ORDER BY id DESC LIMIT 60').bind(id).all(),
    env.DB.prepare(
      `SELECT person, title, body, link, status, tries, error, created, sent_at FROM outbox WHERE id IN (${['owner', 'person'].map(c => `SELECT id FROM (SELECT id FROM outbox WHERE ${c} = ?1 AND status != 'cancelled' ORDER BY created DESC, id DESC LIMIT 40)`).join(' UNION ')}) ORDER BY created DESC, id DESC LIMIT 40`
    )
      .bind(id)
      .all(),
    env.DB.prepare('SELECT DISTINCT person FROM subs').all(),
    env.DB.prepare('SELECT id, name, state, failed FROM people WHERE id != ?').bind(id).all(),
    env.DB.prepare(
      "SELECT id, name, status, created FROM invites WHERE owner = ? AND status IN ('sent', 'agreed', 'declined') ORDER BY id"
    )
      .bind(id)
      .all(),
    env.DB.prepare(
      'SELECT rowid AS id, label, seen, created, token_hash = ?2 AS here FROM devices WHERE person = ?1 ORDER BY here DESC, seen DESC'
    )
      .bind(id, device)
      .all(),
    env.DB.prepare('SELECT 1 AS yes FROM subs WHERE person = ? AND device = ?').bind(id, device).first()
  ]);
  const s = row.state,
    { plan, more, lost = false, ...mine } = await readDetails(env, row),
    timing = TIMING.normal,
    phones = new Set(subs.results.map(x => x.person)),
    nameOf = p => s.contacts.find(c => c.user === p)?.name || 'a contact';
  const watching = [];
  for (const p of people.results) {
    const o = readState(p),
      i = o ? o.contacts.findIndex(c => c.user === id) : -1;
    if (i < 0) continue;
    const t = [o, o.side].find(x => x && isLive(x) && x.told.includes(i));
    watching.push({
      id: p.id,
      name: p.name,
      stuck: stuckSince(p, now),
      alert: t ? await linkFor(env, p.id, i, t.run) : '',
      test: !!t?.quick,
      handling: !!t && t.phase === 'handling' && t.handler === i,
      paused: o.phase === 'paused' ? o.pausedUntil : 0,
      off: o.phase === 'off',
      asked: o.ask?.person === id && now - o.ask.at < 60 * MIN ? o.ask.at : 0,
      noAsks: !!o.noAsks
    });
  }
  return {
    now,
    id,
    lastRun: +last || 0,
    stuck: stuckSince(row, now),
    detailsLost: lost,
    phones: phones.has(id) ? 1 : 0,
    linked: !!link,
    devices: devices.results.map(x => ({ id: x.id, label: x.label || 'Phone', seen: x.seen || 0, here: !!x.here })),
    name: s.name,
    tz: s.tz,
    last: s.last || 0,
    watching,
    noAsks: !!s.noAsks,
    ask: s.ask || null,
    most: MOST_CONTACTS,
    contacts: s.contacts.map(c => (c.user ? { ...c, ready: phones.has(c.user) } : c)),
    invites: invites.results.map(i => ({
      ...i,
      status: i.status !== 'declined' && i.created < now - INVITE_DAYS * 1440 * MIN ? 'expired' : i.status
    })),
    plan: {
      time: s.time,
      grace: s.grace,
      every: s.every || 0,
      days: s.days || null,
      quiet: s.quiet || null,
      method: s.method || 'tap'
    },
    timing: {
      remindBefore: timing.remindBefore,
      lastWarningBefore: timing.lastWarningBefore,
      textAfter: timing.textAfter,
      nextContactAfter: timing.nextContactAfter
    },
    main: { ...showTrack(s, s), nextDue: s.phase === 'paused' ? nextDue(s.time, s.tz, s.pausedUntil, s) : s.due },
    timer: running(s) ? { ...showTrack(s, s.side), plan: plan || '', more: more || '' } : null,
    details: mine,
    events: events.results,
    messages: msgs.results.map(({ person, ...m }) =>
      person === id ? m : { ...m, title: `To ${nameOf(person)}: ${m.title}`, link: '/' }
    )
  };
}

const words = (v, max) =>
  String(v || '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
const clean = (v, fallback) => words(v, 30) || fallback;
// These can reduce protection, so they always need the PIN.
const ALWAYS_PIN = ['pause', 'settings', 'contacts', 'method', 'stop'],
  METHOD_PIN = ['checkIn', 'endTimer', 'addTime', 'postpone'];
// What still works before a person has turned on their own check-ins.
const WHEN_OFF = ['begin', 'contacts', 'method', 'asks'];

async function addPerson(env, now, { name, tz, hash, pin }) {
  if (!goodZone(tz)) throw new Problem('Your time zone was not recognised.');
  const id = await env.DB.prepare(
    "INSERT INTO people (name, code, pin, state, created) VALUES (?, ?, '', ?, ?) RETURNING id"
  )
    .bind(name, hash, JSON.stringify(blank(name, tz)), now)
    .first('id');
  await env.DB.prepare('UPDATE people SET pin = ? WHERE id = ?')
    .bind(await pinSeal(env, id, pin), id)
    .run();
  return id;
}
// Messages still on their way to other people are kept until they are sent or two hours old.
async function removePerson(env, id) {
  await env.DB.batch(
    [
      ['people', 'id'],
      ['devices', 'person'],
      ['subs', 'person'],
      ['events', 'person'],
      ['invites', 'owner'],
      ['outbox', 'person'],
      ['outbox', "status != 'pending' AND owner"]
    ].map(([t, c]) => env.DB.prepare(`DELETE FROM ${t} WHERE ${c} = ?`).bind(id))
  );
}
// Signed-in phones. Each has its own secret, which only that phone holds.
const YEAR = 31536000,
  setCookie = (t, age = YEAR) => `__Host-d=${t}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;
const labelOf = req => {
  const a = req.headers.get('user-agent') || '';
  return /iPhone|iPod/.test(a)
    ? 'iPhone'
    : /iPad/.test(a)
      ? 'iPad'
      : /Android/.test(a)
        ? 'Android phone'
        : /Macintosh/.test(a)
          ? 'Mac or iPad'
          : 'Computer or other device';
};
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
async function signIn(env, req, id, now, extra = {}) {
  const t = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO devices (token_hash, person, created, seen, label) VALUES (?1, ?2, ?3, ?3, ?4)')
    .bind(await seal(env, `device:${t}`), id, now, labelOf(req))
    .run();
  return json({ ok: true, ...extra }, 200, { 'set-cookie': setCookie(t) });
}

// These work before signing in. Each one needs a code.
const beforeSignIn = {
  async lookup(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    return json(
      f.kind === 'invite'
        ? { kind: 'invite', from: f.sender, name: f.name, agreed: f.status === 'agreed' }
        : { kind: f.kind }
    );
  },
  async answer(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    if (f.kind !== 'invite') throw new Problem('That code is not an invitation.');
    await env.DB.batch([
      env.DB.prepare('UPDATE invites SET status = ? WHERE id = ?').bind(b.yes ? 'agreed' : 'declined', f.id),
      env.DB.prepare('INSERT INTO events (person, at, text) SELECT ?, ?, ? WHERE ? != ?').bind(
        f.owner,
        now,
        b.yes
          ? `${f.name} agreed to be your contact, and still needs to set up the app`
          : `${f.name} declined your invitation`,
        f.status,
        b.yes ? 'agreed' : 'declined'
      )
    ]);
    return json({ ok: true });
  },
  async setup(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    goodPin(b.pin);
    if (f.kind === 'person') {
      await checkPin(env, f.id, b.pin, now);
      return signIn(env, req, f.id, now);
    }
    if (f.kind === 'first') {
      const id = await addPerson(env, now, { name: clean(b.name, 'You'), tz: b.tz, hash: f.hash, pin: b.pin });
      try {
        await change(env, id, now, s => {
          s.contacts = [{ name: 'Kim', app: true }, { name: 'Jordan' }];
          return actions.begin(s, now, { time: b.time || '09:00', grace: b.grace || 30 });
        });
      } catch (e) {
        await removePerson(env, id);
        throw e;
      }
      return signIn(env, req, id, now);
    }
    if (f.status !== 'agreed') throw new Problem('Accept the invitation first.');
    if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM people').first('n')) >= MOST_PEOPLE)
      throw new Problem('This test is full.', 409);
    // The invitation code was shared, so the new person gets a private code of their own.
    const code = newCode(),
      id = await addPerson(env, now, {
        name: clean(b.name, f.name),
        tz: b.tz,
        hash: await codeSeal(env, code),
        pin: b.pin
      });
    try {
      await useInvite(env, f, id, now);
    } catch (e) {
      await removePerson(env, id);
      throw e;
    }
    return signIn(env, req, id, now, { code: showCode(code) });
  }
};
// An invitation works once, even if two people try it at the same moment.
async function useInvite(env, f, person, now) {
  const used = await env.DB.prepare(
    "UPDATE invites SET status = 'joined' WHERE id = ? AND status IN ('sent', 'agreed')"
  )
    .bind(f.id)
    .run();
  if (!used.meta.changes) throw new Problem('That invitation has already been used.', 409);
  try {
    await change(env, f.owner, now, s => between.join(s, now, { person, name: f.name }));
  } catch (e) {
    await env.DB.prepare('UPDATE invites SET status = ? WHERE id = ?').bind(f.status, f.id).run();
    throw e;
  }
}

const post = {
  async subscribe(env, { person: id, device }, b, now) {
    const { endpoint, keys = {} } = b;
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
      .bind(endpoint, keys.p256dh, keys.auth, now, id, device)
      .run();
  },
  async act(env, { person: id }, b, now) {
    const name = b.action;
    if (!['quickTest', 'sos', 'resume', 'startTimer', 'begin', 'asks', ...ALWAYS_PIN, ...METHOD_PIN].includes(name))
      throw new Problem('Unknown action.');
    const first = (await load(env, id)).state,
      asks = s => ALWAYS_PIN.includes(name) || (METHOD_PIN.includes(name) && (s.method === 'pin' || anyLive(s))),
      needsPin = asks(first);
    if (seenBefore(first, b.key)) return;
    if (first.phase === 'off' && !WHEN_OFF.includes(name)) throw new Problem('Turn on your check-ins first.', 409);
    if (needsPin && !b.pin) return json({ needsPin: true });
    if (needsPin) await checkPin(env, id, b.pin, now);
    const plan = words(b.plan, 200),
      more = words(b.more, 300);
    await change(
      env,
      id,
      now,
      s =>
        once(s, b.key, () =>
          asks(s) && !needsPin
            ? { error: 'Your contacts have just been alerted. Check in again with your PIN.' }
            : actions[name](s, now, b)
        ),
      (d, s, before) => {
        if (name === 'startTimer') {
          d.plan = plan;
          d.more = more;
          if (b.keep && plan)
            d.saved = [
              { name: plan, more, minutes: +b.minutes },
              ...(d.saved || []).filter(x => x.name !== plan)
            ].slice(0, 5);
        }
        // A note lasts until the next check-in, and a trip plan until its timer is over.
        if (name === 'checkIn' && s.run !== before.run) delete d.note;
        if (!planNeeded(s)) {
          delete d.plan;
          delete d.more;
        }
      }
    );
  },
  async details(env, { person: id }, b, now) {
    await changeDetails(env, id, now, d => {
      delete d.lost;
      for (const k in LIMITS) d[k] = words(b[k], LIMITS[k]);
    });
  },
  async note(env, { person: id }, b, now) {
    const text = words(b.text, 300);
    await changeDetails(env, id, now, d => {
      if (text) d.note = { text, at: now };
      else delete d.note;
    });
  },
  async forgetTimer(env, { person: id }, b, now) {
    await changeDetails(env, id, now, d => {
      d.saved = (d.saved || []).filter(x => x.name !== b.name);
    });
  },
  async pin(env, { person: id }, b, now) {
    goodPin(b.next);
    await checkPin(env, id, b.pin, now);
    await env.DB.batch([
      env.DB.prepare('UPDATE people SET pin = ? WHERE id = ?').bind(await pinSeal(env, id, b.next), id),
      env.DB.prepare('INSERT INTO events (person, at, text) VALUES (?, ?, ?)').bind(id, now, 'PIN changed')
    ]);
  },
  // A new code is for a lost phone or a code someone has seen, so it signs every other phone out.
  async newCode(env, me, b, now) {
    const id = me.person;
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, id, b.pin, now);
    const code = newCode();
    await env.DB.prepare('UPDATE people SET code = ? WHERE id = ?')
      .bind(await codeSeal(env, code), id)
      .run();
    await signOut(env, me, '1');
    return json({ ...(await view(env, me, now)), code: showCode(code) });
  },
  async signOut(env, me, b, now) {
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, me.person, b.pin, now);
    const other = await env.DB.prepare(
      'SELECT 1 AS yes FROM devices WHERE rowid = ? AND person = ? AND token_hash != ?'
    )
      .bind(+b.device || 0, me.person, me.device)
      .first();
    if (!other) throw new Problem('Choose one of your other phones.');
    await signOut(env, me, 'rowid = ?', +b.device);
  },
  // The server never sends an invitation. The user shares the link themselves.
  async invite(env, me, b, now) {
    const id = me.person;
    const name = words(b.name, 20),
      s = (await load(env, id)).state,
      code = newCode();
    if (!name) throw new Problem('Enter their first name.');
    const waiting = (
      await env.DB.prepare("SELECT name FROM invites WHERE owner = ? AND status IN ('sent', 'agreed') AND created > ?")
        .bind(id, now - INVITE_DAYS * 1440 * MIN)
        .all()
    ).results;
    if ([...s.contacts, ...waiting].some(c => c.name.toLowerCase() === name.toLowerCase()))
      throw new Problem('You already have a contact or invitation with that name.');
    if (s.contacts.length + waiting.length >= MOST_CONTACTS)
      throw new Problem(`You can have up to ${MOST_CONTACTS} contacts. Remove one first.`);
    await env.DB.prepare('INSERT INTO invites (owner, name, code, created) VALUES (?, ?, ?, ?)')
      .bind(id, name, await codeSeal(env, code), now)
      .run();
    return json({ ...(await view(env, me, now)), invited: { name, code: showCode(code), path: `/join#${code}` } });
  },
  async uninvite(env, { person: id }, b) {
    await env.DB.prepare('DELETE FROM invites WHERE id = ? AND owner = ?')
      .bind(+b.id || 0, id)
      .run();
  },
  // For someone who already has the app.
  async accept(env, { person: id }, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    if (f.kind !== 'invite') throw new Problem('That code is not an invitation.');
    if (f.owner === id) throw new Problem('That is your own invitation. Send it to someone else.');
    await useInvite(env, f, id, now);
  },
  async leave(env, { person: id }, b, now) {
    await change(env, +b.id || 0, now, s => between.leave(s, now, { person: id }));
  },
  async ask(env, { person: id }, b, now) {
    await change(env, +b.id || 0, now, s => between.ask(s, now, { person: id }));
  },
  async erase(env, { person: id }, b, now) {
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, id, b.pin, now);
    if (anyLive((await load(env, id)).state)) throw new Problem('An alert is active. Check in first.', 409);
    const others = (await env.DB.prepare('SELECT id, state FROM people WHERE id != ?').bind(id).all()).results.filter(
      p => readState(p)?.contacts.some(c => c.user === id)
    );
    for (const p of others) await change(env, p.id, now, s => between.leave(s, now, { person: id }));
    // Real contacts are told they are no longer needed. Those messages outlive the account.
    if ((await load(env, id)).state.contacts.some(c => c.user)) {
      await change(env, id, now, s => actions.contacts(s, now, { list: s.contacts.filter(c => !c.user) }));
    }
    await removePerson(env, id);
    return json({ setup: true }, 200, { 'set-cookie': setCookie('', 0) });
  }
};

// A contact's link names one contact and one alert, and is signed so it can't be guessed.
async function contactView(env, req, b, now) {
  const [who, i, run, sig] = String(req.headers.get('x-link') || '').split('.');
  if (!sig || !same(sig, await seal(env, `contact:${who}.${i}.${run}`)))
    throw new Problem('This link is not right. Open it again from the message.', 404);
  const at = +i,
    r = +run,
    owner = +who;
  const ended = { error: 'This alert has ended.' };
  if (b)
    await change(env, owner, now, s =>
      once(
        s,
        b.key,
        () =>
          onRun(s, r, t =>
            t.run === r || b.action === 'undo'
              ? rules.contact(t, now, { i: at, action: b.action, news: b.news })
              : ended
          ) || ended
      )
    );
  else
    await change(env, owner, now, s =>
      onRun(s, r, t => (t.run === r && isLive(t) && t.told.includes(at) && unopened(t, at) ? open(t, at) : null))
    );
  const row = await load(env, owner);
  if (!row) throw new Problem('This alert has ended.', 404);
  const s = row.state,
    t = trackOf(s, r),
    live = !!t && t.run === r && isLive(t) && t.told.includes(at),
    you = s.contacts[at]?.name || '';
  const out = {
    now,
    name: s.name,
    you,
    live,
    zone: s.tz,
    canUndo: !live && !!t && t.undo?.by === at && t.undo.state.run === r && t.undo.until > now,
    pausedUntil: s.phase === 'paused' && s.run === r ? s.pausedUntil : 0
  };
  if (!live) {
    // Why it ended, from the last all clear sent for this alert. Undoing one replaces it.
    // Left out after a day, or if they have missed something since, so an old link never says they are safe now.
    if ([s, s.side].some(x => x && (isLive(x) || ['late', 'last'].includes(x.phase)))) return out;
    const end = await env.DB.prepare(
      "SELECT kind, body, created FROM outbox WHERE owner = ? AND run = ? AND kind IN ('clear', 'clearBy', 'reopened') ORDER BY id DESC LIMIT 1"
    )
      .bind(owner, r)
      .first();
    return end && end.kind !== 'reopened' && now - end.created < 1440 * MIN
      ? { ...out, clear: { text: end.body, at: end.created } }
      : out;
  }
  // Private details are sent only while this contact has an active alert.
  const d = await readDetails(env, row),
    { seen } = row,
    plan = planFor(s, r);
  return {
    ...out,
    test: !!t.quick,
    pretend: !s.contacts[at].user,
    sos: t.sos,
    timer: !!t.timer,
    dueAt: t.due,
    updates: UPDATES,
    last: s.last || 0,
    seen,
    handling: t.phase === 'handling' ? (t.handler === at ? 'you' : s.contacts[t.handler].name) : '',
    cant: t.cant.includes(at),
    phone: d.phone || '',
    addr: d.addr || '',
    med: d.med || '',
    access: d.access || '',
    care: d.care || '',
    note: d.note || null,
    plan: (plan && d.plan) || '',
    more: (plan && d.more) || '',
    planEnds: plan?.ends || 0
  };
}

async function handle(req, env, ctx, now) {
  const url = new URL(req.url),
    path = url.pathname;
  if (path === '/health') return health(env, now);
  if (!path.startsWith('/api/')) {
    const f = req.method === 'GET' && FILES[path];
    return f
      ? new Response(f[0], { headers: { ...HEADERS, 'content-type': `${f[1]}; charset=utf-8` } })
      : new Response('Not found', { status: 404, headers: HEADERS });
  }
  const name = path.slice(5);
  let body = null;
  if (req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) throw new Problem('Not allowed.', 403);
    const text = await req.text();
    if (text.length > 4000) throw new Problem('Too much was sent.', 413);
    try {
      body = JSON.parse(text);
    } catch {
      /* handled below */
    }
    if (!body || typeof body !== 'object') throw new Problem('That request could not be read.');
  } else if (req.method !== 'GET') throw new Problem('Not allowed.', 405);
  const res = await answer(req, env, name, body, now);
  // Messages go out after the reply, so a slow phone never slows a tap. Any that fail are tried again by the timer.
  if (body) ctx.waitUntil(flush(env, now).catch(e => console.error(e.stack || e)));
  return res;
}
async function answer(req, env, name, body, now) {
  if (name === 'contact') return json(await contactView(env, req, body, now));
  if (body && Object.hasOwn(beforeSignIn, name)) return beforeSignIn[name](env, body, now, req);
  const me = await signedIn(env, req);
  if (!me) return json({ setup: true }, 401);
  const res = await signedInCall(req, env, me, name, body, now);
  // A phone in use stays signed in. Renewed once a day.
  if (now - (me.seen || 0) > 1440 * MIN && !res.headers.has('set-cookie')) {
    await env.DB.prepare('UPDATE devices SET seen = ?1, label = ?2 WHERE token_hash = ?3')
      .bind(now, labelOf(req), me.device)
      .run();
    res.headers.set('set-cookie', setCookie(cookie(req)));
  }
  return res;
}
async function signedInCall(req, env, me, name, body, now) {
  const id = me.person;
  await env.DB.prepare('UPDATE people SET seen = ?1 WHERE id = ?2 AND seen < ?1 - 60000').bind(now, id).run();
  if (name === 'status' && !body)
    return json({ ...(await view(env, me, now)), key: publicKey(JSON.parse(env.VAPID_KEY)) });
  if (!body || !Object.hasOwn(post, name)) throw new Problem('Not found.', 404);
  const early = await post[name](env, me, body, now, req);
  return early || json(await view(env, me, now));
}

// For an outside monitor, because a timer that has stopped can't report itself. It says nothing about anyone.
async function health(env, now) {
  const last = +(await getMeta(env, 'last_run')) || 0,
    stuck = await env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE failed <= ?')
      .bind(now - FAILING_FOR)
      .first('n');
  const problem = now - last > 5 * MIN ? 'The timer has stopped.' : stuck ? 'Some checks are failing.' : '';
  return new Response(problem || 'ok', { status: problem ? 503 : 200, headers: HEADERS });
}

const clock = env => (env.TEST_CLOCK ? getMeta(env, 'test_now').then(v => +v || Date.now()) : Date.now());
export default {
  async fetch(req, env, ctx) {
    try {
      return await handle(req, env, ctx, await clock(env));
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      console.error(e.stack || e);
      return json({ error: 'The server had a problem. Try again.' }, 500);
    }
  },
  async scheduled(event, env) {
    const now = await clock(env);
    await tick(env, now);
    await setMeta(env, 'last_run', now);
    await forgetTries(env, now);
    await cleanUp(env, now);
  }
};
