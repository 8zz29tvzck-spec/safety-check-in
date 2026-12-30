// The real Worker with a new, empty database and a pretend push service. Each test has its own, so any test can run alone.
import test from 'node:test';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ece from 'http_ece';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

export const MIN = 60000,
  DAY = 1440 * MIN,
  CODE = 'TESTCODE23',
  PIN = '4821',
  THEIR_PIN = '2468',
  SECRET = 'local-test-secret',
  SITE = 'https://test.local';
const server = fileURLToPath(new URL('../../', import.meta.url));

// Sets up a database the way a new copy is, one numbered change after another.
export async function migrate(db, from = '', to = '~') {
  for (const f of (await readdir(`${server}migrations`)).sort().filter(f => f >= from && f < to)) {
    const sql = (await readFile(`${server}migrations/${f}`, 'utf8')).replace(/^--.*$/gm, '');
    for (const q of sql
      .split(';')
      .map(x => x.trim())
      .filter(Boolean))
      await db.prepare(q).run();
  }
}
export async function start({ hour = '2026-12-27T10:00:00Z' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'check-in-')),
    inboxes = new Map();
  // slow: milliseconds the push service takes. answer: what it says, for each address. pushed: the addresses, in order.
  const r = { pushed: [], requests: [], slow: 0, answer: () => 201, now: Date.parse(hour) };
  const push = http.createServer((q, s) => {
    const parts = [];
    q.on('data', x => parts.push(x));
    q.on('end', () =>
      setTimeout(() => {
        const status = r.answer(q.url),
          body = Buffer.concat(parts);
        r.pushed.push(q.url);
        r.requests.push({ url: q.url, headers: q.headers, body });
        if (status === 201) inboxes.get(q.url)?.(body);
        s.writeHead(status).end();
      }, r.slow)
    );
  });
  await new Promise(done => push.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${push.address().port}`,
    jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  let mf;
  const boot = async () => {
    mf = new Miniflare({
      ...convertV4MiniflareOptions({
        modules: true,
        script: await readFile(`${server}dist/worker.js`, 'utf8'),
        compatibilityDate: '2026-07-01',
        d1Databases: ['DB'],
        bindings: { APP_SECRET: SECRET, VAPID_KEY: JSON.stringify(jwk), TEST_CLOCK: '1', TEST_PUSH_ORIGIN: origin }
      }),
      resourcePersistencePath: dir
    });
    r.db = await mf.getD1Database('DB');
    r.base = (await mf.ready).origin;
  };
  await boot();
  await migrate(r.db);
  await r.db
    .prepare("INSERT INTO meta VALUES ('code', ?)")
    .bind(crypto.createHmac('sha256', SECRET).update(`code:${CODE}`).digest('base64url'))
    .run();
  Object.assign(r, { pushOrigin: origin, vapid: JSON.stringify(jwk) });
  r.restart = async () => {
    await mf.dispose();
    await boot();
  };
  r.get = path => mf.dispatchFetch(SITE + path);
  r.health = async () => {
    const res = await r.get('/health');
    return { status: res.status, text: await res.text() };
  };
  r.setNow = async t => {
    r.now = t;
    await r.db
      .prepare("INSERT INTO meta VALUES ('test_now', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1")
      .bind(String(t))
      .run();
  };
  // copies: how many times the timer runs at the same moment.
  r.minutes = async (n, copies = 1) => {
    for (let i = 0; i < n; i++) {
      await r.setNow(r.now + MIN);
      const w = await mf.getWorker();
      await Promise.all(Array.from({ length: copies }, () => w.scheduled({ cron: '* * * * *' })));
    }
  };
  r.count = (table, where = '1', ...values) =>
    r.db
      .prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`)
      .bind(...values)
      .first('n');
  // Messages go out after the reply. This waits until none are due or on their way.
  r.sent = async () => {
    const waiting = () =>
      r.db
        .prepare(
          "SELECT 1 AS yes FROM outbox WHERE status = 'pending' AND (next_try <= ? OR (tries > 0 AND error IS NULL))"
        )
        .bind(r.now)
        .first();
    for (let i = 0; i < 200 && (await waiting()); i++) await new Promise(done => setTimeout(done, 10));
  };
  // One phone: keeps its own cookie, and reads the notifications sent to it (got).
  r.phone = ({ address = '192.0.2.1', agent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)' } = {}) => {
    const p = { cookie: '', set: null, wait: true, got: [] };
    p.call = async (path, body, headers = {}) => {
      const res = await mf.dispatchFetch(`${SITE}/api/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'cf-connecting-ip': address,
          'user-agent': agent,
          ...(p.cookie ? { cookie: p.cookie } : {}),
          ...(body ? { origin: SITE } : {}),
          ...headers
        },
        body: body && JSON.stringify(body)
      });
      const out = { status: res.status, d: await res.json() };
      if (body && p.wait) await r.sent();
      p.set = res.headers.get('set-cookie');
      if (p.set) p.cookie = p.set.split(';')[0];
      return out;
    };
    p.act = (action, extra) => p.call('act', { action, ...extra });
    p.status = async () => (await p.call('status')).d;
    p.signIn = (code = CODE, pin = PIN, more = {}) =>
      p.call('setup', { code, pin, name: 'Alex', time: '09:00', grace: '30', tz: 'Australia/Sydney', ...more });
    const keys = crypto.createECDH('prime256v1'),
      auth = crypto.randomBytes(16);
    keys.generateKeys();
    p.subscribe = name => {
      inboxes.set(`/${name}`, body =>
        p.got.push(
          JSON.parse(
            ece.decrypt(body, { version: 'aes128gcm', privateKey: keys, authSecret: auth.toString('base64url') })
          )
        )
      );
      return p.call('subscribe', {
        endpoint: `${origin}/${name}`,
        keys: { p256dh: keys.getPublicKey('base64url'), auth: auth.toString('base64url') }
      });
    };
    // What has arrived since the last time this was asked.
    p.news = () => p.got.splice(0).map(m => m.title);
    // Opens the page behind the newest notification whose title matches. It works without signing in, as a contact's link does.
    p.link = title => {
      const h = { 'x-link': p.got.findLast(m => title.test(m.title)).link.split('#')[1] },
        stranger = r.phone();
      const see = async () => (await stranger.call('contact', null, h)).d;
      return {
        see,
        says: (action, extra) => stranger.call('contact', { action, ...extra }, h),
        open: () => stranger.call('contact', null, h),
        id: h['x-link']
      };
    };
    return p;
  };
  // The first account: Alex, with two pretend contacts, Kim (who has the app) and Jordan. Their messages come to Alex.
  r.alex = async () => {
    const a = r.phone();
    await a.signIn();
    a.id = 1;
    await a.subscribe('alex');
    return a;
  };
  // Someone who accepts an invitation from a person who is signed in.
  r.contact = async (owner, name, pin = THEIR_PIN) => {
    const c = r.phone(),
      { code } = (await owner.call('invite', { name })).d.invited;
    await c.call('answer', { code, yes: true });
    await c.call('setup', { code, pin, name, tz: 'Australia/Sydney' });
    c.id = (await c.status()).id;
    return c;
  };
  r.end = async () => {
    await mf.dispose();
    push.closeAllConnections();
    push.close();
    await rm(dir, { recursive: true, force: true });
  };
  await r.setNow(r.now);
  return r;
}
// A test with a server of its own.
export const using = (name, f, options) =>
  test(name, async () => {
    const r = await start(options);
    try {
      await f(r);
    } finally {
      await r.end();
    }
  });
