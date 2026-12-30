// Runs the real Worker and database locally, with a pretend phone that decrypts what it is sent.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import * as ece from 'http_ece';
import { migrate } from './helpers/rig.js';

const MIN = 60000,
  CODE = 'TESTCODE23',
  PIN = '4821',
  SECRET = 'local-test-secret',
  O = 'https://test.local';
const hmac = t => crypto.createHmac('sha256', SECRET).update(t).digest('base64url');
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  jwk = privateKey.export({ format: 'jwk' });
let mf,
  db,
  push,
  origin,
  cookie,
  dir,
  mode = 201,
  got = [],
  now = Date.parse('2026-12-27T10:00:00Z');
const phone = crypto.createECDH('prime256v1');
phone.generateKeys();
const auth = crypto.randomBytes(16);

const boot = () => {
  mf = new Miniflare({
    ...convertV4MiniflareOptions({
      modules: true,
      scriptPath: 'dist/worker.js',
      compatibilityDate: '2026-07-01',
      d1Databases: ['DB'],
      bindings: { APP_SECRET: SECRET, VAPID_KEY: JSON.stringify(jwk), TEST_CLOCK: '1', TEST_PUSH_ORIGIN: origin }
    }),
    resourcePersistencePath: dir
  });
};
const call = async (path, body, h = {}) => {
  const r = await mf.dispatchFetch(O + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { origin: O } : {}), ...h },
    body: body && JSON.stringify(body)
  });
  const d = await r.json();
  if (body) await sent();
  return { status: r.status, h: r.headers, d };
};
// Messages go out after the reply. This waits until none are due or on their way.
const sent = async () => {
  for (
    let i = 0;
    i < 200 &&
    (await db
      .prepare(
        "SELECT 1 AS yes FROM outbox WHERE status = 'pending' AND (next_try <= ? OR (tries > 0 AND error IS NULL))"
      )
      .bind(now)
      .first());
    i++
  )
    await new Promise(r => setTimeout(r, 10));
};
const setNow = async t => {
  now = t;
  await db
    .prepare("INSERT INTO meta VALUES ('test_now', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1")
    .bind(String(t))
    .run();
};
const cron = async (n = 1) => {
  const w = await mf.getWorker();
  await Promise.all(Array.from({ length: n }, () => w.scheduled({ cron: '* * * * *' })));
};
const minutes = async (n, copies = 1) => {
  for (let i = 0; i < n; i++) {
    await setNow(now + MIN);
    await cron(copies);
  }
};
const titles = () => got.map(g => g.title),
  state = async () => (await call('/api/status')).d.main;
const act = (action, extra) => call('/api/act', { action, ...extra });
const link = g => ({ 'x-link': g.link.split('#')[1] });

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'alerts-'));
  push = http.createServer((q, s) => {
    const c = [];
    q.on('data', x => c.push(x));
    q.on('end', () => {
      if (mode !== 201) {
        s.writeHead(mode).end('no');
        return;
      }
      const m = JSON.parse(
        ece.decrypt(Buffer.concat(c), {
          version: 'aes128gcm',
          privateKey: phone,
          authSecret: auth.toString('base64url')
        })
      );
      const [, t, k] = q.headers.authorization.match(/^vapid t=(.+), k=(.+)$/),
        [a, b, sig] = t.split('.'),
        claims = JSON.parse(Buffer.from(b, 'base64url'));
      assert.equal(claims.aud, origin);
      assert.ok(claims.exp * 1000 - now <= 864e5);
      assert.ok(
        crypto.verify(
          'sha256',
          Buffer.from(`${a}.${b}`),
          { key: crypto.createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' },
          Buffer.from(sig, 'base64url')
        )
      );
      assert.equal(
        k,
        Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString(
          'base64url'
        )
      );
      got.push(m);
      s.writeHead(201).end();
    });
  });
  await new Promise(r => push.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${push.address().port}`;
  boot();
  db = await mf.getD1Database('DB');
  await migrate(db);
  await db
    .prepare("INSERT INTO meta VALUES ('code', ?)")
    .bind(hmac(`code:${CODE}`))
    .run();
  await setNow(now);
});
after(async () => {
  await mf.dispose();
  push.close();
  miaServer?.closeAllConnections();
  miaServer?.close();
});
const subscribe = () =>
  call('/api/subscribe', {
    endpoint: `${origin}/phone`,
    keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') }
  });

test('setup needs the right code, and locks after too many wrong tries', async () => {
  const good = { code: 'test-code23', pin: PIN, name: 'Alex', time: '09:00', grace: '30', tz: 'Australia/Sydney' };
  assert.equal((await call('/api/status')).status, 401);
  for (let i = 0; i < 20; i++) assert.equal((await call('/api/setup', { ...good, code: 'nope' })).status, 403);
  assert.equal((await call('/api/setup', good)).status, 429);
  await setNow(now + 6 * MIN);
  const r = await call('/api/setup', good);
  assert.equal(r.status, 200, JSON.stringify(r.d));
  assert.match(r.h.get('set-cookie'), /Secure; HttpOnly; SameSite=Strict/);
  cookie = r.h.get('set-cookie').split(';')[0];
  assert.equal((await state()).phase, 'wait');
});
test('other sites, other push hosts and other pages are refused', async () => {
  assert.equal((await call('/api/act', { action: 'checkIn' }, { origin: 'https://evil.example' })).status, 403);
  for (const endpoint of [
    'https://evil.example/x',
    'https://push.apple.com.evil.example/x',
    'http://web.push.apple.com/x',
    'https://a@web.push.apple.com/x'
  ])
    assert.equal(
      (
        await call('/api/subscribe', {
          endpoint,
          keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') }
        })
      ).status,
      400
    );
  assert.equal((await call('/api/constructor', {})).status, 404);
  assert.equal((await call('/api/act', { action: 'contact', i: 0 })).status, 400);
});
test('a missed check-in sends each message once, even when the timer runs three times at once', async () => {
  assert.equal((await subscribe()).d.phones, 1);
  const { due } = await state();
  await setNow(due - 11 * MIN);
  await minutes(47, 3);
  assert.deepEqual(titles(), [
    'Check-in due soon',
    'Are you OK?',
    'Last warning',
    'TEST, app message to Kim: Alex missed a check-in',
    'TEST, text to Kim: Alex missed a check-in',
    'TEST, text to Jordan: Alex missed a check-in'
  ]);
  assert.match(got[1].body, /9:00 am.*Kim at 9:30 am/);
});
test('the alert survives a restart', async () => {
  await mf.dispose();
  boot();
  db = await mf.getD1Database('DB');
  got = [];
  assert.equal((await state()).phase, 'alert');
  await minutes(5);
  assert.deepEqual(titles(), ['TEST, text to Kim: Still no answer from Alex']);
});
test('a contact link works for that contact and alert only', async () => {
  const h = link(got[0]);
  const keep = cookie;
  cookie = '';
  let r = await call('/api/contact', null, h);
  assert.deepEqual([r.d.live, r.d.you, r.d.name], [true, 'Kim', 'Alex']);
  assert.equal((await call('/api/contact', null, { 'x-link': h['x-link'].replace(/^1\.0/, '1.1') })).status, 404);
  assert.equal((await call('/api/contact', null, { 'x-link': 'x' })).status, 404);
  got = [];
  r = await call('/api/contact', { action: 'handle' }, h);
  assert.equal(r.d.handling, 'you');
  cookie = keep;
  await cron();
  assert.deepEqual(titles(), ['TEST, text to Jordan: Kim is handling it', 'Kim is handling it']);
});
test('checking in during an alert needs the PIN, then everyone is told', async () => {
  const h = got[0];
  got = [];
  assert.deepEqual((await act('checkIn')).d, { needsPin: true });
  assert.equal((await act('checkIn', { pin: '0000' })).status, 403);
  assert.equal((await state()).phase, 'handling');
  assert.equal((await act('checkIn', { pin: PIN })).d.main.phase, 'wait');
  assert.deepEqual(titles(), ['TEST, app message to Kim: All clear', 'TEST, text to Jordan: All clear']);
  assert.equal((await call('/api/contact', null, link(h))).d.live, false);
  const ended = (await call('/api/contact', null, link(h))).d.clear;
  assert.equal(ended.text, 'Alex has checked in and is safe.');
  assert.equal(ended.at, now);
  assert.equal((await call('/api/contact', { action: 'safe' }, link(h))).status, 409);
});
test('a failed message is tried again until it gets through, and only once', async () => {
  got = [];
  mode = 500;
  await act('quickTest');
  await minutes(1);
  let m = (await call('/api/status')).d.messages[0];
  assert.equal(m.status, 'pending');
  assert.match(m.error, /500/);
  mode = 201;
  await minutes(2);
  assert.equal(titles().filter(t => t === 'Check-in due soon').length, 1);
  assert.ok(titles().includes('Are you OK?'));
});
test('checking in stops messages that have not gone out yet', async () => {
  await act('checkIn');
  await act('quickTest');
  mode = 500;
  await minutes(2);
  await act('checkIn');
  got = [];
  mode = 201;
  await minutes(10);
  assert.deepEqual(got, []);
});
test('messages wait when a phone is no longer registered, and go when it is back', async () => {
  mode = 410;
  await act('sos');
  assert.equal((await call('/api/status')).d.phones, 0);
  mode = 201;
  got = [];
  await minutes(1);
  assert.deepEqual(got, []);
  assert.match((await call('/api/status')).d.messages[0].error, /No phone/);
  await subscribe();
  await minutes(2);
  assert.ok(titles().includes('TEST, app message to Kim: Alex needs help'));
});
test('"safe" can be undone from the same link', async () => {
  const kim = link(got.find(g => /to Kim/.test(g.title)));
  let r = await call('/api/contact', { action: 'safe' }, kim);
  assert.deepEqual([r.d.live, r.d.canUndo], [false, true]);
  r = await call('/api/contact', { action: 'undo' }, kim);
  assert.deepEqual([r.d.live, r.d.handling], [true, 'you']);
  assert.equal(r.d.clear, undefined);
  assert.equal((await act('checkIn', { pin: PIN })).d.main.phase, 'wait');
  assert.match((await call('/api/contact', null, kim)).d.clear.text, /checked in/);
});
test('two actions at once cannot both win', async () => {
  const r = await Promise.all([act('sos'), act('sos'), act('sos')]);
  assert.equal(r.filter(x => x.status === 200).length, 1);
  assert.equal(
    await db.prepare("SELECT COUNT(*) n FROM outbox WHERE kind = 'sos' AND created = ?").bind(now).first('n'),
    1
  );
  await act('checkIn', { pin: PIN });
});
test('the same code and PIN sign a reinstalled app back in', async () => {
  const old = cookie;
  cookie = '';
  const base = { code: CODE, name: 'x', time: '10:00', grace: '15', tz: 'UTC' };
  assert.equal((await call('/api/setup', { ...base, pin: '9999' })).status, 403);
  const r = await call('/api/setup', { ...base, pin: PIN });
  assert.equal(r.status, 200);
  cookie = r.h.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/status')).d.plan.time, '09:00');
  assert.notEqual(old, cookie);
  assert.equal((await status()).linked, false);
  assert.equal((await subscribe()).d.linked, true); // the app does this by itself
});

const status = async () => (await call('/api/status')).d;
test('a timer runs beside the usual check-ins, and its plan is shown only during its alert', async () => {
  got = [];
  const due = (await state()).due;
  await act('startTimer', { minutes: 30, plan: 'River track', more: 'Blue car', keep: true });
  let d = await status();
  assert.equal(d.timer.plan, 'River track');
  assert.equal(d.main.due, due);
  assert.deepEqual(d.details.saved, [{ name: 'River track', more: 'Blue car', minutes: 30 }]);
  assert.equal((await act('startTimer', { minutes: 30 })).status, 409);
  assert.equal((await act('quickTest')).status, 409);
  await minutes(20);
  assert.deepEqual(titles(), ['Your timer ends soon']);
  await act('addTime');
  await minutes(12);
  assert.equal(titles().length, 1);
  await minutes(59);
  d = await status();
  assert.equal(d.timer.live, true);
  assert.equal(d.main.due, due);
  assert.deepEqual(d.timer.told, [{ name: 'Kim', state: 'told' }]);
  const g = got.find(x => /Kim: Alex didn't end a timer/.test(x.title)),
    keep = cookie;
  cookie = '';
  let r = await call('/api/contact', null, link(g));
  assert.deepEqual([r.d.live, r.d.plan, r.d.more], [true, 'River track', 'Blue car']);
  got = [];
  await call('/api/contact', { action: 'handle' }, link(g));
  r = await call('/api/contact', { action: 'news', news: 'On my way' }, link(g));
  assert.equal(r.status, 200);
  assert.equal((await call('/api/contact', { action: 'news', news: 'anything' }, link(g))).status, 409);
  await call('/api/contact', { action: 'safe' }, link(g));
  r = await call('/api/contact', { action: 'undo' }, link(g));
  assert.equal(r.d.handling, 'you');
  assert.equal(r.d.plan, 'River track');
  cookie = keep;
  await cron();
  assert.ok(titles().includes('Kim: On my way'));
  assert.ok(titles().includes('Kim said you are safe'));
  assert.deepEqual((await act('checkIn')).d, { needsPin: true });
  d = (await act('checkIn', { pin: PIN })).d;
  assert.equal(d.timer, null);
  assert.equal(d.main.due, due);
  r = await call('/api/contact', null, link(g));
  assert.equal(r.d.live, false);
  assert.equal(r.d.plan, undefined);
});
test('private details are encrypted, and a contact sees them only during an alert', async () => {
  const made = {
    addr: '14 Sample Street',
    med: 'Asthma',
    access: 'Key at unit 4',
    care: 'Biscuit the cat',
    phone: '0400 000 000'
  };
  await call('/api/details', { ...made, other: 'x' });
  await call('/api/note', { text: 'Walking to the shops' });
  const raw = await db.prepare('SELECT details FROM people WHERE id = 1').first('details');
  assert.doesNotMatch(raw, /Sample|Asthma|shops/);
  got = [];
  await act('sos');
  const g = got[0];
  let r = await call('/api/contact', null, link(g));
  for (const k in made) assert.equal(r.d[k], made[k]);
  assert.equal(r.d.note.text, 'Walking to the shops');
  assert.ok(r.d.seen);
  const d = (await act('checkIn', { pin: PIN })).d;
  assert.equal(d.details.note, undefined);
  assert.equal(d.details.addr, made.addr);
  r = await call('/api/contact', null, link(g));
  assert.equal(r.d.addr, undefined);
  assert.equal(r.d.phone, undefined);
  // An old link never says someone is safe while a newer alert is on, or a day later.
  assert.match(r.d.clear.text, /is safe/);
  await act('sos');
  assert.equal((await call('/api/contact', null, link(g))).d.clear, undefined);
  await act('checkIn', { pin: PIN });
  const t = now;
  assert.ok((await call('/api/contact', null, link(g))).d.clear);
  await setNow(t + 1441 * MIN);
  assert.equal((await call('/api/contact', null, link(g))).d.clear, undefined);
  await setNow(t);
});
test('schedule, method, contacts and PIN changes need the PIN', async () => {
  for (const [a, b] of [
    ['settings', { time: '08:00', grace: 15 }],
    ['contacts', { list: [{ name: 'Ann' }] }],
    ['method', { method: 'pin' }],
    ['pause', { hours: 4 }]
  ])
    assert.deepEqual((await act(a, b)).d, { needsPin: true });
  let d = (await act('settings', { time: '08:00', grace: 15, days: [1, 2, 3, 4, 5], pin: PIN })).d;
  assert.deepEqual(d.plan.days, [1, 2, 3, 4, 5]);
  d = (await act('settings', { time: '08:00', grace: 15, every: 4, quiet: ['22:00', '07:00'], pin: PIN })).d;
  assert.equal(d.plan.every, 4);
  assert.equal(
    (await act('settings', { time: '08:00', grace: 15, every: 4, quiet: ['00:00', '23:59'], pin: PIN })).status,
    409
  );
  assert.equal((await act('contacts', { list: [{ name: 'Ann' }, { name: 'ann' }], pin: PIN })).status, 409);
  d = (await act('contacts', { list: [{ name: 'Ann', app: true }, { name: 'Bo' }, { name: 'Cy' }], pin: PIN })).d;
  assert.equal(d.contacts.length, 3);
  got = [];
  await act('pause', { hours: 4, tell: true, pin: PIN });
  assert.equal(titles().filter(t => /paused check-ins/.test(t)).length, 3);
  const r = await call('/api/contact', null, link(got[0]));
  assert.ok(r.d.pausedUntil);
  await act('resume');
  await act('method', { method: 'pin', pin: PIN });
  assert.deepEqual((await act('postpone', { minutes: 60 })).d, { needsPin: true });
  assert.equal((await call('/api/pin', { pin: '0000', next: '7777' })).status, 403);
  assert.equal((await call('/api/pin', { pin: PIN, next: '7777' })).status, 200);
  assert.equal((await act('method', { method: 'tap', pin: PIN })).status, 403);
  assert.equal((await act('method', { method: 'tap', pin: '7777' })).status, 200);
});

// A second person, with their own phone and cookie.
const maPhone = crypto.createECDH('prime256v1');
maPhone.generateKeys();
const maAuth = crypto.randomBytes(16);
const as = async (c, f) => {
  const keep = cookie;
  cookie = c;
  try {
    return await f();
  } finally {
    cookie = keep;
  }
};
let mia,
  inviteCode,
  miaGot = [],
  miaServer;
test('an invitation has to be accepted, works once, and gives a new account of its own', async () => {
  miaServer = http.createServer((q, s) => {
    const c = [];
    q.on('data', x => c.push(x));
    q.on('end', () => {
      miaGot.push(
        JSON.parse(
          ece.decrypt(Buffer.concat(c), {
            version: 'aes128gcm',
            privateKey: maPhone,
            authSecret: maAuth.toString('base64url')
          })
        )
      );
      s.writeHead(201).end();
    });
  });
  let d = (await call('/api/invite', { name: 'Mia' })).d;
  inviteCode = d.invited.code;
  assert.match(inviteCode, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  assert.equal(d.invited.path, `/join#${inviteCode.replace('-', '')}`);
  assert.equal(d.invites[0].status, 'sent');
  assert.equal((await call('/api/invite', { name: 'mia' })).status, 400);
  assert.equal((await call('/api/accept', { code: inviteCode })).status, 400);
  assert.doesNotMatch(
    JSON.stringify((await db.prepare('SELECT * FROM invites').all()).results),
    new RegExp(inviteCode.replace('-', ''))
  );
  const person = { code: inviteCode, pin: '2468', name: 'Mia', tz: 'Australia/Perth' };
  await as('', async () => {
    assert.deepEqual((await call('/api/lookup', { code: inviteCode.toLowerCase() })).d, {
      kind: 'invite',
      from: 'Alex',
      name: 'Mia',
      agreed: false
    });
    assert.equal((await call('/api/setup', person)).status, 400);
    assert.equal((await call('/api/answer', { code: inviteCode, yes: true })).status, 200);
    const [a, b] = await Promise.all([call('/api/setup', person), call('/api/setup', person)]),
      ok = [a, b].filter(x => x.status === 200);
    assert.equal(ok.length, 1);
    mia = ok[0].h.get('set-cookie').split(';')[0];
    assert.match(ok[0].d.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    assert.notEqual(ok[0].d.code, inviteCode);
    assert.equal((await call('/api/setup', person)).status, 403); // the shared code no longer opens anything
    assert.equal((await call('/api/setup', { code: ok[0].d.code, pin: '1111' })).status, 403);
    assert.equal((await call('/api/setup', { code: ok[0].d.code, pin: '2468' })).status, 200);
  });
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM people').first('n'), 2);
  d = await status();
  assert.deepEqual(d.contacts.at(-1), { name: 'Mia', app: true, user: d.contacts.at(-1).user, ready: false });
  assert.equal(d.invites.length, 0);
});
test('each person sees only their own things', async () => {
  const d = await as(mia, status);
  assert.equal(d.main.phase, 'off');
  assert.deepEqual(d.contacts, []);
  assert.deepEqual(d.details, {});
  assert.equal(d.messages.length, 0);
  assert.equal(d.events.length, 0);
  assert.equal(d.watching.length, 1);
  assert.equal(d.watching[0].name, 'Alex');
  assert.equal(d.watching[0].alert, '');
  assert.doesNotMatch(JSON.stringify(d), /Sample Street|Asthma|14 /);
  assert.equal((await as(mia, () => act('sos'))).status, 409);
  assert.equal((await as(mia, () => act('checkIn'))).status, 409);
});
test('a real contact is alerted on their own phone only, and a quick test says TEST', async () => {
  const d0 = await status(),
    list = [d0.contacts.at(-1), { name: 'Kim', app: true }];
  await act('contacts', { list, pin: '7777' });
  await new Promise(r => miaServer.listen(0, '127.0.0.1', r));
  const real = origin;
  // Only one test push host is allowed, so Mia's address is changed after it is saved.
  await as(mia, () =>
    call('/api/subscribe', {
      endpoint: `${real}/mia`,
      keys: { p256dh: maPhone.getPublicKey('base64url'), auth: maAuth.toString('base64url') }
    })
  );
  await db
    .prepare('UPDATE subs SET endpoint = ? WHERE person = 2 OR person = ?')
    .bind(`http://127.0.0.1:${miaServer.address().port}/mia`, d0.contacts.at(-1).user)
    .run();
  assert.equal((await status()).contacts[0].ready, true);
  got = [];
  miaGot = [];
  await act('sos');
  assert.deepEqual(
    miaGot.map(m => m.title),
    ['Alex needs help']
  );
  assert.deepEqual(got, []);
  let d = await as(mia, status);
  assert.match(d.watching[0].alert, /^\/c#1\.0\./);
  const h = { 'x-link': d.watching[0].alert.split('#')[1] };
  let r = await as('', () => call('/api/contact', null, h));
  assert.deepEqual(
    [r.d.live, r.d.you, r.d.pretend, r.d.test, r.d.addr],
    [true, 'Mia', false, false, '14 Sample Street']
  );
  assert.equal(
    (await as('', () => call('/api/contact', null, { 'x-link': h['x-link'].replace(/^1/, '2') }))).status,
    404
  );
  assert.equal((await as(mia, () => call('/api/leave', { id: 1 }))).status, 409);
  assert.equal((await status()).messages.find(m => /^To Mia/.test(m.title)).link, '/');
  await call('/api/contact', { action: 'handle' }, h);
  await cron();
  assert.ok(got.some(m => m.title === 'Mia is handling it'));
  miaGot = [];
  await act('checkIn', { pin: '7777' });
  assert.deepEqual(
    miaGot.map(m => m.title),
    ['All clear']
  );
  assert.equal((await as(mia, status)).watching[0].alert, '');
  miaGot = [];
  await act('quickTest');
  await minutes(6);
  assert.equal(miaGot[0].title, 'TEST: Alex missed a check-in');
  await act('checkIn', { pin: '7777' });
});
test('a contact can ask if someone is OK, once at a time, and it never starts an alert', async () => {
  got = [];
  miaGot = [];
  assert.equal((await as(mia, () => call('/api/ask', { id: 1 }))).status, 200);
  assert.deepEqual(
    got.map(m => m.title),
    ['Mia asks if you are OK']
  );
  assert.equal((await as(mia, () => call('/api/ask', { id: 1 }))).status, 409);
  assert.equal((await state()).phase, 'wait');
  await act('checkIn');
  assert.deepEqual(
    miaGot.map(m => m.title),
    ['Alex is OK']
  );
  await act('checkIn');
  assert.equal(miaGot.length, 1);
  await act('asks', { on: false });
  assert.equal((await as(mia, () => call('/api/ask', { id: 1 }))).status, 409);
  await act('asks', { on: true });
  assert.equal((await as(mia, () => call('/api/ask', { id: 99 }))).status, 409);
});
test('both people can look out for each other, with separate timers', async () => {
  await as(mia, async () => {
    const r = await act('begin', { time: '07:00', grace: 15 });
    assert.equal(r.d.main.phase, 'wait');
    assert.equal((await act('sos')).status, 409);
    const c = (await call('/api/invite', { name: 'Al' })).d.invited.code;
    inviteCode = c;
  });
  assert.equal((await call('/api/accept', { code: inviteCode })).status, 200);
  assert.equal((await status()).watching[0].name, 'Mia');
  await act('pause', { hours: 72, pin: '7777' });
  got = [];
  miaGot = [];
  const due = (await as(mia, status)).main.due;
  await setNow(due - 11 * MIN);
  await minutes(28);
  assert.deepEqual(miaGot.map(m => m.title).slice(0, 3), ['Check-in due soon', 'Are you OK?', 'Last warning']);
  assert.ok(got.some(m => m.title === 'Mia missed a check-in'));
  await as(mia, () => act('checkIn', { pin: '2468' }));
  assert.ok(got.some(m => m.title === 'All clear'));
});
test("one person's broken record does not stop another person's alert", async () => {
  const keep = await db.prepare('SELECT state FROM people WHERE id = 1').first('state');
  await db.prepare("UPDATE people SET state = '{', next_at = 1 WHERE id = 1").run();
  miaGot = [];
  const id = await db.prepare('SELECT MAX(id) id FROM people').first('id');
  await db.prepare('UPDATE people SET next_at = next_at WHERE id = ?').bind(id).run();
  const st = JSON.parse(await db.prepare('SELECT state FROM people WHERE id = ?').bind(id).first('state'));
  await setNow(st.next);
  await cron();
  assert.deepEqual(
    miaGot.map(m => m.title),
    ['Check-in due soon']
  );
  await db.prepare('UPDATE people SET state = ?, next_at = NULL WHERE id = 1').bind(keep).run();
  await as(mia, () => act('checkIn'));
  await act('checkIn');
});
test('a contact can stop, a person can delete everything, and a new sign-in code replaces the old one', async () => {
  got = [];
  const r = await call('/api/newCode', { pin: '7777' });
  assert.match(r.d.code, /-/);
  await as('', async () => {
    assert.equal((await call('/api/setup', { code: CODE, pin: '7777' })).status, 403);
    assert.equal((await call('/api/setup', { code: r.d.code, pin: '7777' })).status, 200);
  });
  assert.equal((await as(mia, () => call('/api/leave', { id: 1 }))).status, 200);
  await cron();
  assert.ok(got.some(m => m.title === 'Mia is no longer your contact'));
  assert.deepEqual(await as(mia, async () => (await call('/api/erase', {})).d), { needsPin: true });
  assert.equal((await as(mia, () => call('/api/erase', { pin: '2468' }))).d.setup, true);
  assert.equal((await as(mia, () => call('/api/status'))).status, 401);
  assert.equal((await status()).watching.length, 0);
  for (const t of ['devices', 'subs', 'events', 'outbox'])
    assert.equal(await db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE person != 1`).first('n'), 0, t);
  miaServer.close();
});
test('with no contacts, the app keeps reminding the person instead of failing', async () => {
  await act('contacts', { list: [], pin: '7777' });
  got = [];
  const { due } = await state();
  await setNow(due - 11 * MIN);
  await minutes(11 + 30 + 62);
  assert.equal(titles().filter(t => t === 'Still waiting for you').length, 2);
  assert.equal((await act('sos')).status, 409);
  assert.equal((await act('checkIn')).d.main.phase, 'wait');
});
