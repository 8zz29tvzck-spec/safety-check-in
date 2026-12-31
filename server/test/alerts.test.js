// The real Worker and database, and phones that decrypt what they are sent: one person's check-ins, alerts and private details.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DAY, MIN, PIN, using } from './helpers/rig.js';

// Alex, just after both contacts were told about a missed check-in.
async function missed(r, minutes = 36) {
  const a = await r.alex(),
    { due } = (await a.status()).main;
  await r.setNow(due - 11 * MIN);
  await r.minutes(11 + minutes);
  return a;
}
const phase = async a => (await a.status()).main.phase;

using('a missed check-in sends each message once, even when the timer runs three times at once', async r => {
  const a = await r.alex(),
    { due } = (await a.status()).main;
  await r.setNow(due - 11 * MIN);
  await r.minutes(47, 3);
  assert.match(a.got[1].body, /9:00 am.*Kim at 9:30 am/);
  assert.deepEqual(a.news(), [
    'Check-in due soon',
    'Are you OK?',
    'Last warning',
    'TEST, app message to Kim: Alex missed a check-in',
    'TEST, text to Kim: Alex missed a check-in',
    'TEST, text to Jordan: Alex missed a check-in'
  ]);
});
using('the alert survives a restart', async r => {
  const a = await missed(r);
  a.news();
  await r.restart();
  assert.equal(await phase(a), 'alert');
  await r.minutes(5);
  assert.deepEqual(a.news(), ['TEST, text to Kim: Still no answer from Alex']);
});
using('notifications are signed for the push service they go to, and for no longer than a day', async r => {
  const a = await r.alex();
  await a.act('sos');
  const { headers } = r.requests[0],
    [, token, key] = headers.authorization.match(/^vapid t=(.+), k=(.+)$/),
    [head, claims, signature] = token.split('.'),
    jwk = JSON.parse(r.vapid);
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.equal(aud, r.pushOrigin);
  assert.ok(exp * 1000 > r.now && exp * 1000 - r.now <= DAY);
  assert.match(sub, /^https:/);
  const good = crypto.verify(
    'sha256',
    Buffer.from(`${head}.${claims}`),
    { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url')
  );
  assert.ok(good);
  assert.equal(
    key,
    Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString(
      'base64url'
    )
  );
});

using("a contact's link works for that contact and alert only", async r => {
  const a = await missed(r),
    kim = a.link(/Kim/),
    d = await kim.see();
  assert.deepEqual([d.live, d.you, d.name], [true, 'Kim', 'Alex']);
  const as = id => r.phone().call('contact', null, { 'x-link': id });
  const [who, contact, run, seal] = kim.id.split('.');
  for (const id of [
    `2.${contact}.${run}.${seal}`,
    `${who}.${+contact + 1}.${run}.${seal}`,
    `${who}.${contact}.${+run + 1}.${seal}`,
    'x',
    ''
  ])
    assert.equal((await as(id)).status, 404, id);
});
using('a contact who answers is seen by the person and the other contacts', async r => {
  const a = await missed(r),
    kim = a.link(/Kim/);
  a.news();
  assert.equal((await kim.says('handle')).d.handling, 'you');
  assert.deepEqual(a.news(), ['TEST, text to Jordan: Kim is handling it', 'Kim is handling it']);
  assert.deepEqual((await a.status()).main.told, [
    { name: 'Kim', state: 'handling' },
    { name: 'Jordan', state: 'told' }
  ]);
});
using('checking in during an alert needs the PIN, then everyone is told', async r => {
  const a = await missed(r),
    kim = a.link(/Kim/);
  a.news();
  assert.deepEqual((await a.act('checkIn')).d, { needsPin: true });
  assert.equal((await a.act('checkIn', { pin: '0000' })).status, 403);
  assert.equal(await phase(a), 'alert');
  assert.equal((await a.act('checkIn', { pin: PIN })).d.main.phase, 'wait');
  assert.deepEqual(a.news(), ['TEST, text to Kim: All clear', 'TEST, text to Jordan: All clear']);
  const { live, clear } = await kim.see();
  assert.equal(live, false);
  assert.deepEqual(clear, { text: 'Alex has checked in and is safe.', at: r.now });
  assert.equal((await kim.says('safe')).status, 409);
});
using('"safe" can be undone from the same link', async r => {
  const a = await missed(r),
    kim = a.link(/Kim/);
  let { d } = await kim.says('safe');
  assert.deepEqual([d.live, d.canUndo], [false, true]);
  ({ d } = await kim.says('undo'));
  assert.deepEqual([d.live, d.handling, d.clear], [true, 'you', undefined]);
  assert.ok(a.news().includes('Kim said you are safe'));
  await a.act('checkIn', { pin: PIN });
  assert.match((await kim.see()).clear.text, /checked in/);
});
using('an old link never says someone is safe while a newer alert is on, or a day later', async r => {
  const a = await missed(r),
    kim = a.link(/Kim/);
  await a.act('checkIn', { pin: PIN });
  assert.ok((await kim.see()).clear);
  await a.act('sos');
  assert.equal((await kim.see()).clear, undefined);
  await a.act('checkIn', { pin: PIN });
  assert.ok((await kim.see()).clear);
  await r.setNow(r.now + DAY + MIN);
  assert.equal((await kim.see()).clear, undefined);
});
using('two calls for help at once cannot both win', async r => {
  const a = await r.alex(),
    all = await Promise.all([a.act('sos'), a.act('sos'), a.act('sos')]);
  assert.deepEqual(all.map(x => x.status).sort(), [200, 409, 409]);
  assert.equal(await r.count('outbox', "kind = 'sos'"), 2); // Kim and Jordan, once each
});

using('a failed message is tried again until it gets through, and only once', async r => {
  const a = await r.alex();
  r.answer = () => 500;
  await a.act('quickTest');
  await r.minutes(1);
  const [m] = (await a.status()).messages;
  assert.equal(m.status, 'pending');
  assert.match(m.error, /500/);
  r.answer = () => 201;
  await r.minutes(2);
  assert.deepEqual(a.news().sort(), ['Are you OK?', 'Check-in due soon']);
});
using('checking in stops messages that have not gone out yet', async r => {
  const a = await r.alex();
  r.answer = () => 500;
  await a.act('quickTest');
  await r.minutes(2);
  await a.act('checkIn');
  r.answer = () => 201;
  await r.minutes(10);
  assert.deepEqual(a.news(), []);
});
using('messages wait when a phone is no longer registered, and go when it is back', async r => {
  const a = await r.alex();
  r.answer = () => 410;
  await a.act('sos');
  assert.equal((await a.status()).phones, 0);
  r.answer = () => 201;
  await r.minutes(1);
  assert.deepEqual(a.news(), []);
  assert.match((await a.status()).messages[0].error, /No phone/);
  assert.equal((await a.subscribe('alex')).d.phones, 1);
  await r.minutes(2);
  assert.ok(a.news().includes('TEST, app message to Kim: Alex needs help'));
});
using('with no contacts, the app keeps reminding the person instead of failing', async r => {
  const a = await r.alex(),
    { due } = (await a.status()).main;
  await a.act('contacts', { list: [], pin: PIN });
  await r.setNow(due - 11 * MIN);
  await r.minutes(11 + 30 + 62);
  assert.equal(a.news().filter(t => t === 'Still waiting for you').length, 2);
  assert.equal((await a.act('sos')).status, 409);
  assert.equal((await a.act('checkIn')).d.main.phase, 'wait');
});

using("a timer runs beside the usual check-ins and tells contacts when it isn't ended", async r => {
  const a = await r.alex(),
    { due } = (await a.status()).main;
  await a.act('startTimer', { minutes: 30 });
  await a.act('addTime');
  await r.minutes(91);
  assert.deepEqual(a.news(), [
    'Your timer ends soon',
    'Are you OK?',
    'Last warning',
    "TEST, app message to Kim: Alex didn't end a timer"
  ]);
  const { timer, main } = await a.status();
  assert.deepEqual([timer.live, timer.told, main.live, main.due], [true, [{ name: 'Kim', state: 'told' }], false, due]);
  assert.deepEqual((await a.act('checkIn')).d, { needsPin: true });
  const { d } = await a.act('checkIn', { pin: PIN });
  assert.equal(d.timer, null);
  assert.equal(d.main.due, due);
});
using('a trip plan is shown to contacts only during its alert, and can be kept for next time', async r => {
  const a = await r.alex();
  const { d } = await a.act('startTimer', { minutes: 30, plan: 'River track', more: 'Blue car', keep: true });
  assert.equal(d.timer.plan, 'River track');
  assert.deepEqual(d.details.saved, [{ name: 'River track', more: 'Blue car', minutes: 30 }]);
  await r.minutes(61);
  const kim = a.link(/Kim/),
    plan = async () => {
      const x = await kim.see();
      return [x.live, x.plan, x.more];
    };
  assert.deepEqual(await plan(), [true, 'River track', 'Blue car']);
  await kim.says('safe');
  assert.deepEqual(await plan(), [false, undefined, undefined]);
  await kim.says('undo');
  assert.deepEqual(await plan(), [true, 'River track', 'Blue car']);
  await a.act('checkIn', { pin: PIN });
  assert.deepEqual(await plan(), [false, undefined, undefined]);
  assert.deepEqual((await a.call('forgetTimer', { name: 'River track' })).d.details.saved, []);
});
using('a contact who is handling it can send news from the list, and nothing else', async r => {
  const a = await missed(r),
    kim = a.link(/Kim/);
  await kim.says('handle');
  a.news();
  assert.equal((await kim.says('news', { news: 'On my way' })).status, 200);
  assert.ok(a.news().includes('Kim: On my way'));
  assert.equal((await kim.says('news', { news: 'anything' })).status, 409);
});

const PRIVATE = {
  addr: '14 Sample Street',
  med: 'Asthma',
  access: 'Key at unit 4',
  care: 'Biscuit the cat',
  phone: '0400 000 000'
};
using('private details are encrypted in the database', async r => {
  const a = await r.alex();
  await a.call('details', { ...PRIVATE, other: 'x' });
  await a.call('note', { text: 'Walking to the shops' });
  const all = JSON.stringify(
    await Promise.all(
      ['people', 'events', 'outbox', 'meta'].map(async t => (await r.db.prepare(`SELECT * FROM ${t}`).all()).results)
    )
  );
  assert.doesNotMatch(all, /Sample|Asthma|unit 4|Biscuit|0400|shops/);
  const { note, ...rest } = (await a.status()).details;
  assert.deepEqual(rest, PRIVATE);
  assert.equal(note.text, 'Walking to the shops');
});
using('a contact sees private details only during an alert, and a note lasts until the next check-in', async r => {
  const a = await r.alex();
  await a.call('details', PRIVATE);
  await a.call('note', { text: 'Walking to the shops' });
  await a.act('sos');
  const kim = a.link(/Kim/),
    d = await kim.see();
  assert.deepEqual(Object.fromEntries(Object.keys(PRIVATE).map(k => [k, d[k]])), PRIVATE);
  assert.equal(d.note.text, 'Walking to the shops');
  assert.ok(d.seen);
  const mine = (await a.act('checkIn', { pin: PIN })).d.details;
  assert.deepEqual([mine.note, mine.addr], [undefined, PRIVATE.addr]);
  const after = await kim.see();
  for (const k of [...Object.keys(PRIVATE), 'note']) assert.equal(after[k], undefined, k);
});

// Every action, and whether it needs the PIN: always, only when checking in does, or never.
const ALWAYS = {
  settings: { time: '08:00', grace: 15 },
  contacts: { list: [{ name: 'Ann' }] },
  method: { method: 'pin' },
  pause: { hours: 4 },
  stop: {}
};
using('anything that could reduce protection needs the PIN', async r => {
  const a = await r.alex();
  for (const [action, extra] of Object.entries(ALWAYS)) {
    assert.deepEqual((await a.act(action, extra)).d, { needsPin: true }, action);
    assert.equal((await a.act(action, { ...extra, pin: '0000' })).status, 403, action);
  }
  assert.equal(await r.count('events', "text NOT LIKE 'Check-ins turned on'"), 0);
});
using('answering needs the PIN during an alert, or whenever the person chooses that', async r => {
  const a = await r.alex(),
    needs = async (action, extra) => (await a.act(action, extra)).d.needsPin === true;
  await a.act('startTimer', { minutes: 60 });
  assert.equal(await needs('postpone', { minutes: 30 }), false);
  assert.equal(await needs('addTime'), false);
  await a.act('sos');
  for (const action of ['checkIn', 'endTimer', 'addTime']) assert.equal(await needs(action), true, action);
  assert.equal((await a.act('postpone', { minutes: 30 })).status, 409); // no PIN is asked for when it can't be done
  await a.act('checkIn', { pin: PIN });
  await a.act('method', { method: 'pin', pin: PIN });
  for (const action of ['checkIn', 'endTimer', 'addTime', 'postpone']) assert.equal(await needs(action), true, action);
  assert.equal(await needs('sos'), false); // help never waits for a PIN
});
using('a PIN can be changed only with the old one', async r => {
  const a = await r.alex();
  assert.equal((await a.call('pin', { pin: '0000', next: '7777' })).status, 403);
  assert.equal((await a.call('pin', { pin: PIN, next: '12' })).status, 400);
  assert.equal((await a.call('pin', { pin: PIN, next: '7777' })).status, 200);
  assert.equal((await a.act('method', { method: 'pin', pin: PIN })).status, 403);
  assert.equal((await a.act('method', { method: 'pin', pin: '7777' })).status, 200);
});
using('the schedule and contacts a person saves are the ones they see', async r => {
  const a = await r.alex(),
    save = async extra => (await a.act('settings', { time: '08:00', grace: 15, pin: PIN, ...extra })).d.plan;
  assert.deepEqual(await save({ days: [1, 2, 3] }), {
    time: '08:00',
    grace: 15,
    every: 0,
    days: [1, 2, 3],
    quiet: null,
    method: 'tap'
  });
  assert.deepEqual(await save({ every: 4, quiet: ['22:00', '07:00'] }), {
    time: '08:00',
    grace: 15,
    every: 4,
    days: null,
    quiet: ['22:00', '07:00'],
    method: 'tap'
  });
  const { d } = await a.act('contacts', { list: [{ name: 'Ann', app: true }, { name: 'Bo' }], pin: PIN });
  assert.deepEqual(
    d.contacts.map(c => [c.name, c.app]),
    [
      ['Ann', true],
      ['Bo', false]
    ]
  );
});
using('contacts told about a pause can see when it ends', async r => {
  const a = await r.alex();
  await a.act('pause', { hours: 4, tell: true, pin: PIN });
  const link = a.link(/Kim/);
  assert.deepEqual(a.news(), [
    'TEST, app message to Kim: Alex paused check-ins',
    'TEST, text to Jordan: Alex paused check-ins'
  ]);
  assert.equal((await link.see()).pausedUntil, r.now + 240 * MIN);
});
