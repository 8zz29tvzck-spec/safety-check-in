// The real Worker with a new, empty database and a pretend push service. Each test can have its own.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

export const MIN = 60000,
  CODE = 'TESTCODE23',
  PIN = '4821';
const SECRET = 'local-test-secret',
  server = fileURLToPath(new URL('../../', import.meta.url));

// Sets up a database the way a new copy is, one numbered change after another.
export async function migrate(db) {
  for (const f of (await readdir(`${server}migrations`)).sort())
    for (const q of (await readFile(`${server}migrations/${f}`, 'utf8'))
      .replace(/^--.*$/gm, '')
      .split(';')
      .map(x => x.trim())
      .filter(Boolean))
      await db.prepare(q).run();
}
export async function start({ hour = '2026-12-27T10:00:00Z' } = {}) {
  // r.slow: milliseconds the push service takes. r.answer: what it says, for each address.
  const push = http.createServer((q, s) => {
    q.resume();
    setTimeout(() => {
      r.pushed.push(q.url);
      s.writeHead(r.answer(q.url)).end();
    }, r.slow);
  });
  await new Promise(done => push.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${push.address().port}`,
    jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: await readFile(`${server}dist/worker.js`, 'utf8'),
      compatibilityDate: '2026-07-01',
      d1Databases: ['DB'],
      bindings: { APP_SECRET: SECRET, VAPID_KEY: JSON.stringify(jwk), TEST_CLOCK: '1', TEST_PUSH_ORIGIN: origin }
    })
  );
  const db = await mf.getD1Database('DB'),
    r = { db, pushed: [], slow: 0, answer: () => 201, now: Date.parse(hour) };
  await migrate(db);
  await db
    .prepare("INSERT INTO meta VALUES ('code', ?)")
    .bind(crypto.createHmac('sha256', SECRET).update(`code:${CODE}`).digest('base64url'))
    .run();
  r.base = (await mf.ready).origin;
  r.pushOrigin = origin;
  r.vapid = JSON.stringify(jwk);
  r.health = async () => {
    const res = await mf.dispatchFetch('https://test.local/health');
    return { status: res.status, text: await res.text() };
  };
  r.setNow = async t => {
    r.now = t;
    await db
      .prepare("INSERT INTO meta VALUES ('test_now', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1")
      .bind(String(t))
      .run();
  };
  r.minutes = async n => {
    const w = await mf.getWorker();
    for (let i = 0; i < n; i++) {
      await r.setNow(r.now + MIN);
      await w.scheduled({ cron: '* * * * *' });
    }
  };
  // Messages go out after the reply. This waits until none are due or on their way.
  r.sent = async () => {
    for (
      let i = 0;
      i < 200 &&
      (await db
        .prepare(
          "SELECT 1 AS yes FROM outbox WHERE status = 'pending' AND (next_try <= ? OR (tries > 0 AND error IS NULL))"
        )
        .bind(r.now)
        .first());
      i++
    )
      await new Promise(done => setTimeout(done, 10));
  };
  // One browser: keeps its own cookie.
  r.phone = ({ address = '192.0.2.1', agent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)' } = {}) => {
    const p = { cookie: '', set: null, wait: true };
    p.call = async (path, body, headers = {}) => {
      const res = await mf.dispatchFetch(`https://test.local/api/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'cf-connecting-ip': address,
          'user-agent': agent,
          ...(p.cookie ? { cookie: p.cookie } : {}),
          ...(body ? { origin: 'https://test.local' } : {}),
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
    p.signIn = (code = CODE, pin = PIN) =>
      p.call('setup', { code, pin, name: 'Alex', time: '09:00', grace: '30', tz: 'Australia/Sydney' });
    p.subscribe = name => {
      const ec = crypto.createECDH('prime256v1');
      ec.generateKeys();
      return p.call('subscribe', {
        endpoint: `${origin}/${name}`,
        keys: { p256dh: ec.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
      });
    };
    return p;
  };
  // Someone who accepts an invitation from a person who is signed in.
  r.contact = async (owner, name, pin = '2468') => {
    const c = r.phone(),
      { code } = (await owner.call('invite', { name })).d.invited;
    await c.call('answer', { code, yes: true });
    await c.call('setup', { code, pin, name, tz: 'Australia/Sydney' });
    c.id = (await c.call('status')).d.id;
    return c;
  };
  r.end = async () => {
    await mf.dispose();
    push.closeAllConnections();
    push.close();
  };
  await r.setNow(r.now);
  return r;
}
