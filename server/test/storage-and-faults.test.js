// What is kept, what is deleted, and what happens when one person's record or phone has a fault. Each test has its own database.
import assert from 'node:assert/strict';
import { DAY, MIN, PIN, SECRET, migrate, using } from './helpers/rig.js';
const alex = r => r.alex();
const state = async (r, id) =>
  JSON.parse(await r.db.prepare('SELECT state FROM people WHERE id = ?').bind(id).first('state'));
const linkOf = m => ({ 'x-link': m.link.split('#')[1] });
const titles = async p => (await p.call('status')).d.messages.map(m => m.title);
// Makes every step fail for one person, though their record can be read.
const breakSteps = (r, id) =>
  r.db
    .prepare(
      "UPDATE people SET next_at = 1, state = json_set(state, '$.phase', 'late', '$.next', 1, '$.tz', 'Mars/Base') WHERE id = ?"
    )
    .bind(id)
    .run();

using('two private details saved at the same moment are both kept', async r => {
  const a = await alex(r);
  for (let i = 0; i < 100; i++) {
    const both = await Promise.all([
      a.call('note', { text: `note ${i}` }),
      a.call('details', { addr: `address ${i}` })
    ]);
    assert.deepEqual(
      both.map(x => x.status),
      [200, 200]
    );
    const { details } = (await a.call('status')).d;
    assert.equal(details.note.text, `note ${i}`);
    assert.equal(details.addr, `address ${i}`);
  }
});
using('a timer that is refused leaves no plan behind', async r => {
  const a = await alex(r);
  await a.act('sos');
  assert.equal((await a.act('startTimer', { minutes: 60, plan: 'River track' })).status, 409);
  assert.equal(await r.db.prepare('SELECT details FROM people WHERE id = 1').first('details'), null);
});
using('a contact sees the trip plan when the usual check-in is missed first', async r => {
  const a = await alex(r),
    { due } = (await a.call('status')).d.main;
  await r.setNow(due - 5 * MIN);
  await a.act('startTimer', { minutes: 60, plan: 'River track', more: 'Blue car' });
  await a.call('note', { text: 'Phone is low' });
  await r.minutes(41);
  const d = (await a.call('status')).d,
    h = linkOf(d.messages.find(m => /missed a check-in/.test(m.title)));
  const see = async () => (await a.call('contact', null, h)).d;
  let c = await see();
  assert.deepEqual(
    [c.live, c.timer, c.plan, c.more, c.planEnds, c.note.text],
    [true, false, 'River track', 'Blue car', due + 55 * MIN, 'Phone is low']
  );
  await r.minutes(60);
  assert.equal((await a.call('status')).d.timer, null);
  await a.act('sos');
  c = await see();
  assert.equal(c.plan, 'River track');
  await a.act('checkIn', { pin: PIN });
  assert.equal((await see()).plan, undefined);
});

using('who watches whom is put right within a minute, whatever an older version of the server left behind', async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia'),
    sam = await r.contact(a, 'Sam');
  await r.minutes(1); // the daily tidying is done for today
  const watched = async p => (await p.status()).watching.map(w => w.name);
  await r.db.prepare('DELETE FROM watchers WHERE watcher = ?').bind(mia.id).run();
  await r.db.prepare('INSERT INTO watchers VALUES (?, ?)').bind(mia.id, sam.id).run();
  assert.deepEqual(await watched(mia), []);
  assert.deepEqual(await watched(sam), ['Alex']); // a row that is wrong shows nothing
  await r.minutes(1);
  assert.deepEqual(await watched(mia), ['Alex']);
  assert.equal(await r.count('watchers'), 2);
  await r.db.prepare("CREATE TRIGGER t AFTER INSERT ON watchers BEGIN SELECT RAISE(ABORT, 'written again'); END").run();
  await r.db.prepare("CREATE TRIGGER u AFTER DELETE ON watchers BEGIN SELECT RAISE(ABORT, 'deleted'); END").run();
  await r.minutes(1); // nothing is wrong, so nothing is written
  assert.equal(await r.count('watchers'), 2);
});
using('the numbered change that adds watchers fills it from the records already there', async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia');
  await r.db.prepare("INSERT INTO people (name, code, pin, state, created) VALUES ('x', 'x', '', '{', 1)").run();
  await r.db.prepare('DROP TABLE watchers').run();
  await migrate(r.db, '0003', '0004');
  assert.deepEqual((await r.db.prepare('SELECT * FROM watchers').all()).results, [{ owner: 1, watcher: mia.id }]);
});
using('old messages, history, invitations and unused phones are deleted, and recent ones are kept', async r => {
  const a = await alex(r),
    old = r.now - 31 * DAY,
    recent = r.now - 29 * DAY,
    n = async (t, where = '1') => r.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${where}`).first('n');
  for (const [i, at] of [
    [501, old],
    [502, recent]
  ]) {
    await r.db
      .prepare(
        "INSERT INTO outbox (id, kind, title, body, link, created, status, next_try) VALUES (?1, 'x', 'mark', '', '/', ?2, 'sent', 0)"
      )
      .bind(i, at)
      .run();
    await r.db.prepare("INSERT INTO events (person, at, text) VALUES (1, ?, 'mark')").bind(at).run();
    await r.db
      .prepare("INSERT INTO invites (owner, name, code, status, created) VALUES (1, 'mark', ?1, 'declined', ?2)")
      .bind(`c${i}`, at)
      .run();
  }
  for (const [t, days] of [
    ['gone', 367],
    ['kept', 360]
  ]) {
    await r.db
      .prepare('INSERT INTO devices (token_hash, person, created, seen) VALUES (?1, 1, 1, ?2)')
      .bind(t, r.now - days * DAY)
      .run();
  }
  await r.db.prepare("INSERT INTO meta VALUES ('jwt:old', json_object('jwt', 'x', 'until', 1))").run();
  await r.minutes(1);
  for (const [t, where] of [
    ['outbox', "title = 'mark'"],
    ['events', "text = 'mark'"],
    ['invites', "name = 'mark'"],
    ['devices', "token_hash IN ('gone', 'kept')"]
  ])
    assert.equal(await n(t, where), 1, t);
  assert.equal(await n('devices', "token_hash = 'kept'"), 1);
  assert.equal(await n('meta', "k = 'jwt:old'"), 0);
  assert.equal((await a.call('status')).status, 200);
});
using('a phone that still gets alerts is kept, however long since the app was opened', async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia');
  await mia.subscribe('mia');
  await r.setNow(r.now + 400 * DAY);
  await r.minutes(1);
  r.pushed.length = 0;
  await r.db
    .prepare(
      "INSERT INTO outbox (id, owner, person, kind, title, body, link, created, next_try) VALUES (700, 1, ?, 'x', 't', 'b', '/', ?, 0)"
    )
    .bind(mia.id, r.now)
    .run();
  await r.minutes(1);
  assert.ok(r.pushed.includes('/mia'));
});
using('the daily clean-up runs again the next day', async r => {
  await alex(r);
  await r.minutes(1);
  await r.db.prepare("INSERT INTO events (person, at, text) VALUES (1, 1, 'mark')").run();
  const left = () => r.db.prepare("SELECT COUNT(*) n FROM events WHERE text = 'mark'").first('n');
  await r.minutes(2);
  assert.equal(await left(), 1);
  await r.setNow(r.now + DAY);
  await r.minutes(1);
  assert.equal(await left(), 0);
});
using('opening the app reads about as many rows after years of history as it does at first', async r => {
  const a = await alex(r);
  const c = await r.contact(a, 'Mia');
  await a.act('sos');
  const h = linkOf((await a.call('status')).d.messages.find(m => /Kim/.test(m.title)));
  const worker = (await import('../dist/worker.js')).default;
  // Runs the same Worker here, with a database that counts the rows it reads.
  let rows = 0;
  const count = x => {
    rows += [].concat(x).reduce((n, y) => n + (y.meta?.rows_read || 0), 0);
    return x;
  };
  const wrap = q => ({
    q,
    bind: (...v) => wrap(q.bind(...v)),
    run: async () => count(await q.run()),
    all: async () => count(await q.all()),
    first: async k => {
      const [x] = count(await q.all()).results;
      return x ? (k ? x[k] : x) : null;
    }
  });
  const env = {
    APP_SECRET: SECRET,
    VAPID_KEY: r.vapid,
    TEST_CLOCK: '1',
    DB: { prepare: t => wrap(r.db.prepare(t)), batch: async l => count(await r.db.batch(l.map(x => x.q))) }
  };
  const reads = async (path, headers) => {
    rows = 0;
    const res = await worker.fetch(new Request(`https://test.local/api/${path}`, { headers }), env, { waitUntil() {} });
    assert.equal(res.status, 200);
    return rows;
  };
  const both = async () => [await reads('status', { cookie: a.cookie }), await reads('contact', h)];
  const few = await both();
  assert.ok(few[0] > 5 && few[1] > 0);
  await r.db
    .prepare(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4000) INSERT INTO outbox (id, owner, person, run, kind, title, body, link, created, status, next_try) SELECT 9000000 + i, 1 + i % 3, 1 + i % 3, 900 + i, 'x', 't', 'b', '/', ?1 - i, 'sent', 0 FROM n"
    )
    .bind(r.now - DAY)
    .run();
  await r.db
    .prepare(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4000) INSERT INTO events (person, at, text) SELECT 1 + i % 3, 1, 't' FROM n"
    )
    .run();
  const many = await both();
  assert.ok(many[0] < few[0] + 400, `status: ${few[0]} then ${many[0]}`);
  assert.ok(many[1] < few[1] + 20, `contact: ${few[1]} then ${many[1]}`);
  assert.ok(c.id);
});

for (const damaged of ['{', '{}', 'null'])
  using(
    `one damaged record (${damaged}) does not break other people's screens or stop them deleting their account`,
    async r => {
      const a = await alex(r),
        mia = await r.contact(a, 'Mia'),
        sam = await r.contact(a, 'Sam');
      await r.db.prepare('UPDATE people SET state = ? WHERE id = ?').bind(damaged, sam.id).run();
      assert.equal((await a.call('status')).status, 200);
      assert.equal((await mia.call('status')).d.watching.length, 1);
      const own = await sam.call('status');
      assert.equal(own.status, 409);
      assert.match(own.d.error, /nobody will be alerted/i);
      assert.equal((await mia.call('erase', { pin: '2468' })).d.setup, true);
    }
  );
using(
  'private details that cannot be read do not stop a contact answering an alert, or the person checking in',
  async r => {
    const a = await alex(r);
    await a.call('details', { addr: '1 Test St' });
    await r.db.prepare('UPDATE people SET details = \'{"iv":"AAAA","data":"AAAA"}\'').run();
    const d = (await a.act('sos')).d;
    assert.equal(d.detailsLost, true);
    const c = await a.call('contact', null, linkOf(d.messages.find(m => m.link !== '/')));
    assert.equal(c.status, 200);
    assert.equal(c.d.live, true);
    await a.call('note', { text: 'hi' });
    assert.equal((await a.call('status')).d.detailsLost, true); // still says so until they are added again
    assert.equal((await a.act('checkIn', { pin: PIN })).d.main.phase, 'wait');
    assert.equal((await a.call('details', { addr: '2 Test St' })).d.details.addr, '2 Test St');
    assert.equal((await a.call('status')).d.detailsLost, false);
  }
);
using("when one person's checks keep failing, they, their contacts and whoever runs the test are told", async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia');
  await mia.act('begin', { time: '09:00', grace: 30 });
  const { code } = (await mia.call('invite', { name: 'Al' })).d.invited;
  await a.call('accept', { code });
  await breakSteps(r, mia.id);
  await r.minutes(1);
  assert.ok(!(await titles(a)).some(t => /not working/.test(t))); // one bad minute is not worth a message
  await r.minutes(5);
  const mine = (await titles(a)).filter(t => /not working/.test(t));
  assert.equal(mine.length, 1);
  assert.equal(
    await r.db.prepare("SELECT COUNT(*) n FROM outbox WHERE person = ? AND kind = 'stuck'").bind(mia.id).first('n'),
    1
  );
  const d = (await a.call('status')).d;
  assert.ok(d.watching.find(w => w.id === mia.id).stuck);
  assert.equal(d.stuck, 0);
  assert.equal((await r.health()).status, 503);
  // Fixed again: the next good step clears it.
  const s = await state(r, mia.id);
  await r.db
    .prepare('UPDATE people SET state = ? WHERE id = ?')
    .bind(JSON.stringify({ ...s, tz: 'Australia/Sydney' }), mia.id)
    .run();
  await r.minutes(1);
  assert.equal((await mia.call('status')).d.stuck, 0);
  assert.equal((await r.health()).status, 200);
});
using('the person whose checks are failing sees it in their own app, until a check works again', async r => {
  const a = await alex(r);
  await breakSteps(r, 1);
  await r.minutes(4);
  await a.call('note', { text: 'hi' });
  assert.ok((await a.call('status')).d.stuck);
});
using('messages about failing checks never take the number of a real message', async r => {
  const a = await alex(r);
  await breakSteps(r, 1);
  await r.minutes(4);
  assert.ok((await r.db.prepare("SELECT MAX(id) id FROM outbox WHERE kind = 'stuck'").first('id')) < 0);
  assert.ok(a.id);
});
using('the health page says when the timer has stopped, and nothing about anyone', async r => {
  await alex(r);
  assert.equal((await r.health()).status, 503);
  await r.minutes(1);
  let h = await r.health();
  assert.deepEqual([h.status, h.text], [200, 'ok']);
  await r.setNow(r.now + 6 * MIN);
  h = await r.health();
  assert.deepEqual([h.status, h.text], [503, 'The timer has stopped.']);
});
using("every person's alerts run even when many records are broken", async r => {
  const a = await alex(r);
  for (let i = 0; i < 8; i++)
    await r.db
      .prepare("INSERT INTO people (name, code, pin, state, next_at, created) VALUES ('x', ?, '', '{', 1, 1)")
      .bind(`x${i}`)
      .run();
  const { due } = (await a.call('status')).d.main;
  await r.setNow(due - 11 * MIN);
  r.pushed.length = 0;
  await r.minutes(1);
  assert.ok(r.pushed.includes('/alex'));
});

using('a slow push service does not slow a tap', async r => {
  const a = await alex(r);
  a.wait = false;
  r.slow = 1500;
  const t = Date.now();
  assert.equal((await a.act('sos')).status, 200);
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
  await r.sent();
  assert.ok(r.pushed.length);
});
using("one person's slow phone does not hold up another person's message", async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia');
  await mia.subscribe('mia');
  await r.contact(a, 'Sam');
  r.slow = 700;
  for (const [i, p] of [1, 1, 1, mia.id].entries())
    await r.db
      .prepare(
        "INSERT INTO outbox (id, owner, person, kind, title, body, link, created, next_try) VALUES (?, ?, ?, 'x', 't', 'b', '/', ?, 0)"
      )
      .bind(700 + i, p, p, r.now + i)
      .run();
  r.pushed.length = 0;
  await r.minutes(1);
  assert.equal(r.pushed.length, 4);
  assert.ok(r.pushed.indexOf('/mia') < 2);
});
using('deleting an account keeps trying to tell contacts, and removes everything else', async r => {
  const a = await alex(r),
    mia = await r.contact(a, 'Mia');
  await mia.subscribe('mia');
  r.answer = () => 500;
  assert.equal((await a.call('erase', { pin: PIN })).d.setup, true);
  await r.sent();
  assert.equal(await r.db.prepare('SELECT COUNT(*) n FROM outbox WHERE person = 1').first('n'), 0);
  assert.equal(await r.db.prepare('SELECT COUNT(*) n FROM people WHERE id = 1').first('n'), 0);
  r.answer = () => 201;
  r.pushed.length = 0;
  await r.minutes(3);
  assert.deepEqual(r.pushed, ['/mia']);
  assert.ok((await titles(mia)).some(t => /no longer Alex's contact/.test(t)));
});
using('changing the time zone needs the PIN and moves the next check-in', async r => {
  const a = await alex(r),
    { due } = (await a.call('status')).d.main,
    b = { time: '09:00', grace: 30, tz: 'Australia/Perth' };
  assert.deepEqual((await a.act('settings', b)).d, { needsPin: true });
  const { d } = await a.act('settings', { ...b, pin: PIN });
  assert.equal(d.tz, 'Australia/Perth');
  assert.equal(d.main.due - due, 180 * MIN);
});
