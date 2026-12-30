// Who can get in, what a repeat does, and which phones stay signed in. Each test has its own database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CODE, MIN, PIN, start } from './helpers/rig.js';
const DAY = 1440 * MIN;
const using = (name, f) =>
  test(name, async () => {
    const r = await start();
    try {
      await f(r);
    } finally {
      await r.end();
    }
  });
const count = (list, status) => list.filter(x => x.status === status).length;

using('the PIN limit holds however the tries arrive', async r => {
  const a = r.phone();
  await a.signIn();
  const tries = await Promise.all(
    Array.from({ length: 60 }, (_, i) => a.call('pin', { pin: String(1000 + i), next: '1111' }))
  );
  assert.equal(count(tries, 403), 5);
  assert.equal(count(tries, 429), 55);
  assert.equal((await a.call('pin', { pin: PIN, next: '1111' })).status, 429);
  await r.setNow(r.now + 6 * MIN);
  assert.equal((await a.call('pin', { pin: PIN, next: '1111' })).status, 200);
});
using('the right PIN clears earlier slips', async r => {
  const a = r.phone();
  await a.signIn();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 4; i++) assert.equal((await a.call('pin', { pin: '0000', next: PIN })).status, 403);
    assert.equal((await a.call('pin', { pin: PIN, next: PIN })).status, 200);
  }
});
using('wrong codes from one place do not stop sign-in from another', async r => {
  const stranger = r.phone({ address: '198.51.100.7' }),
    a = r.phone();
  for (let i = 0; i < 20; i++) assert.equal((await stranger.call('lookup', { code: `WRONG${i}` })).status, 403);
  assert.equal((await stranger.call('lookup', { code: CODE })).status, 429);
  assert.equal((await a.signIn()).status, 200);
});
using('addresses are not kept in readable form, and old counts are deleted', async r => {
  await r.phone({ address: '198.51.100.7' }).call('lookup', { code: 'WRONG' });
  const rows = async () => (await r.db.prepare("SELECT k, v FROM meta WHERE k LIKE 'try:%'").all()).results;
  assert.equal((await rows()).length, 1);
  assert.doesNotMatch(JSON.stringify(await rows()), /198\.51/);
  await r.setNow(r.now + 2 * DAY);
  await r.minutes(1);
  assert.equal((await rows()).length, 0);
});

using('a repeat of the same request changes nothing the second time', async r => {
  const a = r.phone();
  await a.signIn();
  await a.act('startTimer', { minutes: 60, key: 'k1' });
  const once = await a.act('addTime', { key: 'k2' }),
    twice = await a.act('addTime', { key: 'k2' });
  assert.equal(twice.status, 200);
  assert.equal(twice.d.timer.due, once.d.timer.due);
  assert.equal((await a.act('addTime', { key: 'k3' })).d.timer.due, once.d.timer.due + 30 * MIN);
});
using('a repeated call for help reports success and sends one message', async r => {
  const a = r.phone();
  await a.signIn();
  const both = await Promise.all([a.act('sos', { key: 'k1' }), a.act('sos', { key: 'k1' })]);
  assert.equal(count(both, 200), 2);
  assert.equal(await r.db.prepare("SELECT COUNT(*) n FROM outbox WHERE kind = 'sos'").first('n'), 1);
});
using("a contact's repeated reply reports the result instead of an error", async r => {
  const a = r.phone();
  await a.signIn();
  const d = (await a.act('sos')).d,
    h = { 'x-link': d.messages.find(m => m.link !== '/').link.split('#')[1] };
  const say = () => a.call('contact', { action: 'safe', key: 'c1' }, h);
  assert.equal((await say()).d.live, false);
  const again = await say();
  assert.equal(again.status, 200);
  assert.equal(again.d.canUndo, true);
});

using('a new sign-in code signs out every other phone and stops its notifications', async r => {
  const a = r.phone(),
    lost = r.phone();
  await a.signIn();
  await lost.signIn();
  await a.subscribe('mine');
  await lost.subscribe('lost');
  assert.equal((await a.call('newCode', { pin: PIN })).status, 200);
  assert.equal((await lost.call('status')).status, 401);
  assert.equal((await lost.act('checkIn')).status, 401);
  assert.equal((await a.call('status')).status, 200);
  r.pushed.length = 0;
  await a.act('quickTest');
  await r.minutes(2);
  assert.ok(r.pushed.length);
  assert.ok(r.pushed.every(x => x === '/mine'));
});
using('one other phone can be signed out, with the PIN', async r => {
  const a = r.phone(),
    b = r.phone({ agent: 'Mozilla/5.0 (Linux; Android 15)' });
  await a.signIn();
  await b.signIn();
  const { devices } = (await a.call('status')).d;
  assert.deepEqual(
    devices.map(x => [x.label, x.here]),
    [
      ['iPhone', true],
      ['Android phone', false]
    ]
  );
  const [mine, other] = devices.map(x => x.id);
  assert.deepEqual((await a.call('signOut', { device: other })).d, { needsPin: true });
  assert.equal((await b.call('status')).status, 200);
  assert.equal((await a.call('signOut', { device: mine, pin: PIN })).status, 400);
  assert.equal((await a.call('signOut', { device: other, pin: PIN })).d.devices.length, 1);
  assert.equal((await b.call('status')).status, 401);
});
using("nobody can sign out another person's phone", async r => {
  const a = r.phone();
  await a.signIn();
  await r.db.prepare("INSERT INTO devices (token_hash, person, created) VALUES ('theirs', 99, 1)").run();
  const id = await r.db.prepare("SELECT rowid FROM devices WHERE token_hash = 'theirs'").first('rowid');
  await a.call('signOut', { device: id, pin: PIN });
  await a.call('newCode', { pin: PIN });
  assert.ok(await r.db.prepare("SELECT 1 AS yes FROM devices WHERE token_hash = 'theirs'").first());
});
using('a phone in use stays signed in past a year', async r => {
  const a = r.phone();
  await a.signIn();
  await a.call('status');
  assert.equal(a.set, null);
  await r.setNow(r.now + 2 * DAY);
  await a.call('status');
  assert.match(a.set, /Max-Age=31536000; Secure; HttpOnly; SameSite=Strict/);
  await a.call('status');
  assert.equal(a.set, null);
});
using('a phone signed in before this version can still be used, and is linked to its notifications', async r => {
  const a = r.phone();
  await a.signIn();
  await a.subscribe('mine');
  await r.db.prepare('UPDATE devices SET seen = NULL, label = NULL').run();
  await r.db.prepare('UPDATE subs SET device = NULL').run();
  let d = (await a.call('status')).d;
  assert.equal(d.linked, false);
  assert.equal(d.phones, 1);
  d = (await a.subscribe('mine')).d;
  assert.equal(d.linked, true);
});
