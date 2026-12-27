import { actions, advance, clockText, isLive, nextAt, nextDue, open, unopened } from './rules.js';
import { allowedEndpoint, b64, encrypt, publicKey, signToken } from './push.js';
import app from './app.html';
import contact from './contact.html';
import css from './style.css';
import appJs from './app.client.js';
import contactJs from './contact.client.js';
import sw from './sw.client.js';

const MIN = 60000, KEEP_TRYING = 120 * MIN, SITE = 'https://8zz29tvzck-spec.github.io';
const MANIFEST = JSON.stringify({ name: 'Check-in private test', short_name: 'Check-in test', id: '/', start_url: '/', scope: '/', display: 'standalone', background_color: '#1F3F63', theme_color: '#1F3F63', icons: [192, 512].map(n => ({ src: `${SITE}/safety-check-in/icons/${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) });
const FILES = { '/': [app, 'text/html'], '/c': [contact, 'text/html'], '/style.css': [css, 'text/css'], '/app.js': [appJs, 'text/javascript'], '/contact.js': [contactJs, 'text/javascript'], '/sw.js': [sw, 'text/javascript'], '/manifest.webmanifest': [MANIFEST, 'application/manifest+json'] };
const HEADERS = {
  'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex',
  'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src ${SITE}; img-src 'self' ${SITE}; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
};
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { ...HEADERS, 'content-type': 'application/json', ...headers } });
class Problem extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

async function seal(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
function same(a, b) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return !d; }
const getMeta = (env, k) => env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first('v');
const setMeta = (env, k, v) => env.DB.prepare('INSERT INTO meta (k, v) VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2').bind(k, String(v)).run();

// Five wrong tries lock that secret for five minutes.
async function checkSecret(env, name, given, now) {
  const [stored, fails] = await Promise.all([getMeta(env, name), getMeta(env, `${name}_fails`)]), f = JSON.parse(fails || '{"n":0,"until":0}');
  if (f.until > now) throw new Problem(`Too many wrong tries. Try again in ${Math.ceil((f.until - now) / MIN)} minutes.`, 429);
  if (stored && same(stored, await seal(env, `${name}:${given}`))) { if (f.n) await setMeta(env, `${name}_fails`, '{"n":0,"until":0}'); return; }
  const n = f.n + 1;
  await setMeta(env, `${name}_fails`, JSON.stringify(n >= 5 ? { n: 0, until: now + 5 * MIN } : { n, until: 0 }));
  throw new Problem(name === 'pin' ? 'That PIN is not right.' : 'That setup code is not right.', 403);
}

async function load(env) {
  const row = await env.DB.prepare('SELECT data, version FROM state WHERE id = 1').first();
  return row && { state: JSON.parse(row.data), version: row.version };
}

async function linkFor(env, m) {
  if (m.to === 'user') return '/';
  const id = `${m.contact}.${m.run}`;
  return `/c#${id}.${await seal(env, `contact:${id}`)}`;
}

// Saves the new state and its messages together, and only if nobody else changed the state first.
async function save(env, before, s, out, now) {
  const writer = crypto.randomUUID(), guard = 'WHERE EXISTS (SELECT 1 FROM state WHERE id = 1 AND writer = ?)', work = [];
  work.push(env.DB.prepare('UPDATE state SET data = ?, version = version + 1, writer = ?, next_at = ? WHERE id = 1 AND version = ?').bind(JSON.stringify(s), writer, nextAt(s), before.version));
  if (out.cancel) work.push(env.DB.prepare(`UPDATE outbox SET status = 'cancelled' WHERE status = 'pending' ${out.cancel === 'all' ? '' : "AND kind NOT IN ('clear', 'clearBy')"} AND EXISTS (SELECT 1 FROM state WHERE id = 1 AND writer = ?)`).bind(writer));
  for (const m of out.messages || []) {
    const title = m.to === 'contact' ? `TEST, ${m.by === 'app' ? 'app message' : 'text'} to ${s.contacts[m.contact].name}: ${m.title}` : m.title;
    work.push(env.DB.prepare(`INSERT OR IGNORE INTO outbox (id, kind, title, body, link, created, next_try) SELECT ?, ?, ?, ?, ?, ?, ? ${guard}`).bind(m.id, m.kind, title, m.body, await linkFor(env, m), now, now, writer));
  }
  for (const e of out.events || []) work.push(env.DB.prepare(`INSERT INTO events (at, text) SELECT ?, ? ${guard}`).bind(now, e, writer));
  const done = await env.DB.batch(work);
  return done[0].meta.changes === 1;
}

async function change(env, now, step) {
  for (let i = 0; i < 5; i++) {
    const before = await load(env);
    if (!before) throw new Problem('The test is not set up yet.', 409);
    const s = structuredClone(before.state), out = step(s);
    if (!out) return null;
    if (out.error) throw new Problem(out.error, 409);
    if (await save(env, before, out.state || s, out, now)) return out;
  }
  throw new Problem('The server is busy. Try again.', 503);
}

async function tick(env, now) {
  const due = await env.DB.prepare('SELECT 1 AS yes FROM state WHERE id = 1 AND next_at <= ?').bind(now).first();
  if (due) await change(env, now, s => nextAt(s) <= now ? advance(s, now) : null);
  await flush(env, now);
}

async function token(env, audience, now) {
  const k = `jwt:${audience}`, saved = JSON.parse(await getMeta(env, k) || 'null');
  if (saved && saved.until > now) return saved.jwt;
  const jwt = await signToken(audience, SITE, JSON.parse(env.VAPID_KEY), now);
  await setMeta(env, k, JSON.stringify({ jwt, until: now + 360 * MIN }));
  return jwt;
}

async function sendOne(env, sub, message, now) {
  const audience = new URL(sub.endpoint).origin, key = publicKey(JSON.parse(env.VAPID_KEY));
  const res = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
    headers: { ttl: '3600', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', authorization: `vapid t=${await token(env, audience, now)}, k=${key}` },
    body: await encrypt(JSON.stringify(message), sub)
  });
  if (res.ok) return;
  const why = (await res.text()).slice(0, 200);
  if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(sub.endpoint).run();
  throw new Error(`Push service said ${res.status} ${why}`);
}

// Each message is claimed before it is sent. If the server stops part way, it becomes due again a minute later.
async function flush(env, now) {
  await env.DB.prepare("UPDATE outbox SET status = 'failed' WHERE status = 'pending' AND created < ?").bind(now - KEEP_TRYING).run();
  const due = (await env.DB.prepare("SELECT id FROM outbox WHERE status = 'pending' AND next_try <= ? ORDER BY id LIMIT 8").bind(now).all()).results;
  if (!due.length) return;
  const subs = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM subs ORDER BY created DESC LIMIT 3').all()).results;
  for (const { id } of due) {
    const m = await env.DB.prepare("UPDATE outbox SET tries = tries + 1, next_try = ?1 + 60000 * MIN(tries + 1, 5) - 5000 WHERE id = ?2 AND status = 'pending' AND next_try <= ?1 RETURNING *").bind(now, id).first();
    if (!m) continue;
    let sent = 0, error = subs.length ? '' : 'No phone has notifications turned on';
    for (const sub of subs) try { await sendOne(env, sub, { id: m.id, title: m.title, body: m.body, link: m.link }, now); sent++; } catch (e) { error = String(e.message || e); }
    if (sent) await env.DB.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'pending'").bind(now, id).run();
    else await env.DB.prepare('UPDATE outbox SET error = ? WHERE id = ?').bind(error.slice(0, 300), id).run();
  }
}

const cookie = req => (req.headers.get('cookie') || '').match(/(?:^|; )__Host-d=([\w-]{43})/)?.[1];
async function signedIn(env, req) {
  const t = cookie(req);
  return !!t && !!await env.DB.prepare('SELECT 1 AS yes FROM devices WHERE token_hash = ?').bind(await seal(env, `device:${t}`)).first();
}

async function view(env, now) {
  const [row, last, events, msgs, subs] = await Promise.all([
    load(env), getMeta(env, 'last_run'),
    env.DB.prepare('SELECT at, text FROM events ORDER BY id DESC LIMIT 30').all(),
    env.DB.prepare("SELECT title, body, link, status, tries, error, created, sent_at FROM outbox WHERE status != 'cancelled' ORDER BY id DESC LIMIT 20").all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM subs').first('n')
  ]);
  const { undo, contacts, ...s } = row.state;
  return { now, lastRun: +last || 0, phones: subs, state: { ...s, live: isLive(s), first: contacts[0].name, contact: s.turn >= 0 ? contacts[s.turn].name : '', nextDue: s.phase === 'paused' ? nextDue(s.time, s.tz, s.pausedUntil) : s.due }, contacts, events: events.results, messages: msgs.results };
}

const clean = (v, fallback) => (String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 30) || fallback);
const post = {
  async setup(env, req, b, now) {
    await checkSecret(env, 'code', String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), now);
    if (!/^\d{4,6}$/.test(b.pin || '')) throw new Problem('Choose a PIN of 4 to 6 digits.');
    if (await load(env)) await checkSecret(env, 'pin', b.pin, now);
    else {
      try { new Intl.DateTimeFormat('en-AU', { timeZone: b.tz }); if (!b.tz) throw 0; } catch { throw new Problem('Your time zone was not recognised.'); }
      const s = { name: clean(b.name, 'You'), tz: b.tz, time: '09:00', grace: 30, contacts: [{ name: 'Kim', app: true }, { name: 'Jordan' }], phase: 'wait' };
      const out = actions.settings(s, now, b);
      if (out.error) throw new Problem(out.error);
      await setMeta(env, 'pin', await seal(env, `pin:${b.pin}`));
      await env.DB.batch([
        env.DB.prepare('INSERT INTO state (id, data, version, writer, next_at) VALUES (1, ?, 1, ?, ?)').bind(JSON.stringify(s), 'setup', s.next),
        env.DB.prepare('INSERT INTO events (at, text) VALUES (?, ?)').bind(now, 'Private test set up')
      ]);
    }
    const t = b64(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare('INSERT INTO devices (token_hash, created) VALUES (?, ?)').bind(await seal(env, `device:${t}`), now).run();
    return json({ ok: true }, 200, { 'set-cookie': `__Host-d=${t}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Strict` });
  },
  async subscribe(env, req, b, now) {
    const { endpoint, keys = {} } = b;
    if (!allowedEndpoint(endpoint, env.TEST_PUSH_ORIGIN) || endpoint.length > 1000 || !/^[\w-]{87}$/.test(keys.p256dh || '') || !/^[\w-]{22}$/.test(keys.auth || '')) throw new Problem('This browser\'s notifications are not supported.');
    await env.DB.prepare('INSERT INTO subs (endpoint, p256dh, auth, created) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, created = ?4').bind(endpoint, keys.p256dh, keys.auth, now).run();
  },
  async act(env, req, b, now) {
    const name = b.action;
    if (!['checkIn', 'quickTest', 'sos', 'pause', 'resume', 'settings'].includes(name)) throw new Problem('Unknown action.');
    const row = await load(env), needsPin = name === 'pause' || name === 'settings' || (name === 'checkIn' && isLive(row.state));
    if (needsPin && !b.pin) return json({ needsPin: true });
    if (needsPin) await checkSecret(env, 'pin', String(b.pin), now);
    await change(env, now, s => name === 'checkIn' && isLive(s) && !needsPin ? { error: 'Your contacts have just been alerted. Check in again with your PIN.' } : actions[name](s, now, b));
  }
};

// A contact's link names one contact and one alert, and is signed so it can't be guessed.
async function contactView(env, req, b, now) {
  const [i, run, sig] = String(req.headers.get('x-link') || '').split('.');
  if (!sig || !same(sig, await seal(env, `contact:${i}.${run}`))) throw new Problem('This link is not right. Open it again from the message.', 404);
  const at = +i, mine = s => s.run === +run;
  if (b) await change(env, now, s => mine(s) || (b.action === 'undo' && s.undo?.state.run === +run) ? actions.contact(s, now, { i: at, action: b.action }) : { error: 'This alert has ended.' });
  else await change(env, now, s => mine(s) && isLive(s) && s.told.includes(at) && unopened(s, at) ? open(s, at) : null);
  const s = (await load(env)).state, live = isLive(s) && mine(s), told = live && s.told.includes(at);
  return { now, name: s.name, you: s.contacts[at].name, live: told, sos: s.sos, due: clockText(s.due, s.tz), zone: s.tz, handling: s.phase === 'handling' ? (s.handler === at ? 'you' : s.contacts[s.handler].name) : '', cant: !!s.cant?.includes(at), canUndo: !live && s.undo?.by === at && s.undo.state.run === +run && s.undo.until > now };
}

async function handle(req, env, ctx, now) {
  const url = new URL(req.url), path = url.pathname;
  if (!path.startsWith('/api/')) {
    const f = req.method === 'GET' && FILES[path];
    return f ? new Response(f[0], { headers: { ...HEADERS, 'content-type': `${f[1]}; charset=utf-8` } }) : new Response('Not found', { status: 404, headers: HEADERS });
  }
  const name = path.slice(5);
  let body = null;
  if (req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) throw new Problem('Not allowed.', 403);
    const text = await req.text();
    if (text.length > 4000) throw new Problem('Too much was sent.', 413);
    try { body = JSON.parse(text); } catch { /* handled below */ }
    if (!body || typeof body !== 'object') throw new Problem('That request could not be read.');
  } else if (req.method !== 'GET') throw new Problem('Not allowed.', 405);
  if (name === 'contact') { const v = await contactView(env, req, body, now); if (body) ctx.waitUntil(flush(env, now)); return json(v); }
  if (name === 'setup' && body) return post.setup(env, req, body, now);
  if (!await signedIn(env, req)) return json({ setup: true }, 401);
  if (name === 'status' && !body) return json({ ...await view(env, now), key: publicKey(JSON.parse(env.VAPID_KEY)) });
  if (!body || !Object.hasOwn(post, name)) throw new Problem('Not found.', 404);
  const early = await post[name](env, req, body, now);
  if (early) return early;
  await flush(env, now);
  return json(await view(env, now));
}

const clock = env => env.TEST_CLOCK ? getMeta(env, 'test_now').then(v => +v || Date.now()) : Date.now();
export default {
  async fetch(req, env, ctx) {
    try { return await handle(req, env, ctx, await clock(env)); }
    catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      console.error(e.stack || e);
      return json({ error: 'The server had a problem. Try again.' }, 500);
    }
  },
  async scheduled(event, env) {
    const now = await clock(env);
    await tick(env, now);
    await setMeta(env, 'last_run', now);
  }
};
