// Several people on the real Worker: invitations, looking out for each other, and leaving.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CODE, DAY, MIN, PIN, SECRET, THEIR_PIN, using } from './helpers/rig.js';

const CODES = /^[A-Z2-9]{5}-[A-Z2-9]{5}$/;
// Alex and Mia, who is Alex's first contact and has her own account. She has no check-ins of her own.
async function pair(r) {
  const a = await r.alex(),
    mia = await r.contact(a, 'Mia');
  await mia.subscribe('mia');
  const { contacts } = await a.status();
  await a.act('contacts', { list: [contacts.at(-1), { name: 'Kim', app: true }], pin: PIN });
  a.news();
  mia.news();
  return { a, mia };
}

using('an invitation shows who it is from, and has to be accepted first', async r => {
  const a = await r.alex(),
    stranger = r.phone();
  const { d } = await a.call('invite', { name: 'Mia' }),
    { code } = d.invited;
  assert.match(code, CODES);
  assert.equal(d.invited.path, `/join#${code.replace('-', '')}`);
  assert.equal(d.invites[0].status, 'sent');
  assert.deepEqual((await stranger.call('lookup', { code: code.toLowerCase() })).d, {
    kind: 'invite',
    from: 'Alex',
    name: 'Mia',
    agreed: false
  });
  assert.equal((await stranger.signIn(code, THEIR_PIN)).status, 400);
  await stranger.call('answer', { code, yes: true });
  assert.equal((await stranger.signIn(code, THEIR_PIN)).status, 200);
});
using('an invitation works once, even when two people use it at the same moment', async r => {
  const a = await r.alex(),
    { code } = (await a.call('invite', { name: 'Mia' })).d.invited,
    one = r.phone(),
    two = r.phone();
  await one.call('answer', { code, yes: true });
  const both = await Promise.all([one.signIn(code, THEIR_PIN), two.signIn(code, THEIR_PIN)]),
    good = both.filter(x => x.status === 200);
  assert.equal(good.length, 1);
  assert.equal((await r.phone().signIn(code, THEIR_PIN)).status, 403);
  assert.equal(await r.count('people'), 2);
  // They get a private code of their own, because the invitation was shared.
  assert.match(good[0].d.code, CODES);
  assert.notEqual(good[0].d.code, code);
  assert.equal((await r.phone().signIn(good[0].d.code, '1111')).status, 403);
  assert.equal((await r.phone().signIn(good[0].d.code, THEIR_PIN)).status, 200);
  const { contacts, invites } = await a.status();
  assert.deepEqual([contacts.at(-1).name, contacts.at(-1).ready, invites], ['Mia', false, []]);
});
using('an invitation can be declined, taken back, and runs out after a week', async r => {
  const a = await r.alex(),
    invite = async name => (await a.call('invite', { name })).d.invited.code,
    look = async code => (await r.phone().call('lookup', { code })).status;
  const [no, back, late] = [await invite('Ann'), await invite('Bo'), await invite('Cy')];
  await r.phone().call('answer', { code: no, yes: false });
  assert.equal(await look(no), 403);
  await a.call('uninvite', { id: (await a.status()).invites.find(i => i.name === 'Bo').id });
  assert.equal(await look(back), 403);
  assert.equal(await look(late), 200);
  await r.setNow(r.now + 7 * DAY + 1);
  assert.equal(await look(late), 403);
  assert.deepEqual(
    (await a.status()).invites.map(i => [i.name, i.status]),
    [
      ['Ann', 'declined'],
      ['Cy', 'expired']
    ]
  );
});
using('invitations need a new name, and are not for the person who sent them', async r => {
  const a = await r.alex(),
    { code } = (await a.call('invite', { name: 'Mia' })).d.invited;
  for (const name of ['mia', 'KIM', ' ']) assert.equal((await a.call('invite', { name })).status, 400, name);
  assert.equal((await a.call('accept', { code })).status, 400);
  for (const name of ['Bo', 'Cy']) assert.equal((await a.call('invite', { name })).status, 200);
  assert.match((await a.call('invite', { name: 'Di' })).d.error, /up to 5/); // two contacts and three invitations
});
using('codes are not kept in readable form', async r => {
  const a = await r.alex(),
    { code } = (await a.call('invite', { name: 'Mia' })).d.invited;
  const all = JSON.stringify(
    await Promise.all(
      ['invites', 'people', 'meta'].map(async t => (await r.db.prepare(`SELECT * FROM ${t}`).all()).results)
    )
  );
  assert.doesNotMatch(all, new RegExp(`${code.replace('-', '')}|${CODE}`));
});

using('each person sees only their own things', async r => {
  const { a, mia } = await pair(r);
  await a.call('details', { addr: '14 Sample Street', med: 'Asthma' });
  const d = await mia.status();
  assert.deepEqual([d.main.phase, d.contacts, d.details, d.messages, d.events], ['off', [], {}, [], []]);
  assert.deepEqual(
    d.watching.map(w => [w.name, w.alert]),
    [['Alex', '']]
  );
  assert.doesNotMatch(JSON.stringify(d), /Sample Street|Asthma/);
});
using('someone whose own check-ins are off can only turn them on or set them up', async r => {
  const { mia } = await pair(r);
  for (const action of [
    'sos',
    'checkIn',
    'quickTest',
    'postpone',
    'startTimer',
    'resume',
    'pause',
    'settings',
    'stop',
    'endTimer',
    'addTime'
  ])
    assert.match((await mia.act(action, { pin: THEIR_PIN })).d.error, /Turn on your check-ins first/, action);
  for (const [action, extra] of Object.entries({
    asks: { on: true },
    method: { method: 'tap' },
    contacts: { list: [] },
    begin: { time: '07:00', grace: 15 }
  }))
    assert.equal((await mia.act(action, { ...extra, pin: THEIR_PIN })).status, 200, action);
});
using('a real contact is alerted on their own phone only', async r => {
  const { a, mia } = await pair(r);
  assert.equal((await a.status()).contacts[0].ready, true);
  await a.act('sos');
  assert.deepEqual(
    [a.news(), mia.got.map(m => m.title)],
    [
      ['TEST, app message to Kim: Alex needs help'], // Kim is pretend
      ['Alex needs help']
    ]
  );
  const link = mia.link(/Alex/),
    d = await link.see();
  assert.deepEqual([d.live, d.you, d.pretend, d.test], [true, 'Mia', false, false]);
  // The same link is on Mia's own Home, and is never shown to Alex.
  assert.equal((await mia.status()).watching[0].alert, `/c#${link.id}`);
  assert.equal((await a.status()).messages.find(m => /^To Mia/.test(m.title)).link, '/');
  await link.says('handle');
  assert.ok(a.news().includes('Mia is handling it'));
  mia.news();
  await a.act('checkIn', { pin: PIN });
  assert.deepEqual(mia.news(), ['All clear']);
  assert.equal((await mia.status()).watching[0].alert, '');
});
using("the person is told once when a contact's notifications stop, and not about one who never had them", async r => {
  const { a, mia } = await pair(r);
  await r.contact(a, 'Sam'); // joined, but has not turned notifications on
  await r.minutes(2);
  a.news();
  await r.db.prepare('DELETE FROM subs WHERE person = ?').bind(mia.id).run();
  await r.minutes(3);
  assert.deepEqual(a.news(), ["Mia can't get alerts"]);
  await mia.subscribe('mia-again');
  await r.minutes(2);
  assert.deepEqual(a.news(), []);
  assert.ok((await a.status()).events.some(e => e.text === 'Mia can get alerts again'));
  await r.db.prepare('DELETE FROM subs WHERE person = ?').bind(mia.id).run();
  await r.minutes(2);
  assert.deepEqual(a.news(), ["Mia can't get alerts"]);
});
using("a quick test says TEST on a real contact's phone", async r => {
  const { a, mia } = await pair(r);
  await a.act('quickTest');
  await r.minutes(6);
  assert.equal(mia.news()[0], 'TEST: Alex missed a check-in');
});
using('a contact can ask if someone is OK, once at a time, and it never starts an alert', async r => {
  const { a, mia } = await pair(r),
    ask = async id => (await mia.call('ask', { id })).status;
  assert.equal(await ask(a.id), 200);
  assert.deepEqual(a.news(), ['Mia asks if you are OK']);
  assert.equal(await ask(a.id), 409);
  assert.equal((await a.status()).main.phase, 'wait');
  await a.act('checkIn');
  assert.deepEqual(mia.news(), ['Alex is OK']);
  await a.act('checkIn');
  assert.deepEqual(mia.news(), []);
  await a.act('asks', { on: false });
  assert.equal(await ask(a.id), 409);
  assert.equal(await ask(99), 409);
});
using('both people can look out for each other, with separate timers', async r => {
  const { a, mia } = await pair(r);
  await mia.act('begin', { time: '07:00', grace: 15 });
  const { code } = (await mia.call('invite', { name: 'Al' })).d.invited;
  assert.equal((await a.call('accept', { code })).d.watching[0].name, 'Mia');
  await a.act('pause', { hours: 72, pin: PIN });
  [a, mia].forEach(p => p.news());
  await r.setNow((await mia.status()).main.due - 11 * MIN);
  await r.minutes(28);
  assert.deepEqual(mia.news(), ['Check-in due soon', 'Are you OK?', 'Last warning']);
  assert.deepEqual(a.news(), ['Mia missed a check-in', 'Mia missed a check-in']);
  await mia.act('checkIn', { pin: THEIR_PIN });
  assert.deepEqual(a.news(), ['All clear']);
});
using("one person's broken record does not stop another person's alert", async r => {
  const { a, mia } = await pair(r);
  await mia.act('begin', { time: '07:00', grace: 15 });
  await r.db.prepare("UPDATE people SET state = '{', next_at = 1 WHERE id = ?").bind(a.id).run();
  await r.setNow((await mia.status()).main.due - 11 * MIN);
  await r.minutes(1);
  assert.deepEqual(mia.news(), ['Check-in due soon']);
});

using('a contact can stop, and the person is told', async r => {
  const { a, mia } = await pair(r);
  assert.deepEqual((await mia.call('leave', { id: a.id })).d.watching, []);
  assert.deepEqual(a.news(), ['Mia is no longer your contact']);
  assert.deepEqual(
    (await a.status()).contacts.map(c => c.name),
    ['Kim']
  );
});
using('a contact can stop during an alert, and the next contact is alerted', async r => {
  const { a, mia } = await pair(r);
  await a.act('helpOrder', { all: false, pin: PIN });
  await a.act('sos');
  const link = mia.link(/Alex/);
  assert.equal((await mia.call('leave', { id: a.id })).status, 200);
  assert.deepEqual(a.news(), ['Mia is no longer your contact', 'TEST, app message to Kim: Alex needs help']);
  assert.deepEqual([(await link.see()).live, (await link.says('safe')).status], [false, 409]);
  assert.equal((await a.status()).main.live, true);
});
using('an alert that was on before contacts had permanent ids carries on, with the same links', async r => {
  const { a, mia } = await pair(r);
  await a.act('helpOrder', { all: false, pin: PIN });
  await a.act('sos');
  const link = mia.link(/Alex/),
    s = JSON.parse(await r.db.prepare('SELECT state FROM people WHERE id = 1').first('state'));
  // As the version before this one saved it, where a contact was known by their place in the list.
  const place = id => s.contacts.findIndex(c => c.id === id),
    old = { ...s, ids: undefined, turn: place(s.turn), told: s.told.map(place), texts: [] };
  old.contacts = s.contacts.map(({ id, ...c }) => c);
  await r.db.prepare('UPDATE people SET state = ? WHERE id = 1').bind(JSON.stringify(old)).run();
  await r.minutes(6);
  const [, , run] = link.id.split('.'),
    seal = crypto.createHmac('sha256', SECRET).update(`contact:1.0.${run}`).digest('base64url');
  const see = () => r.phone().call('contact', null, { 'x-link': `1.0.${run}.${seal}` });
  assert.deepEqual([(await see()).d.live, (await see()).d.you], [true, 'Mia']);
  assert.ok(a.news().includes('TEST, app message to Kim: Alex needs help'));
});
using('a person can delete everything about themselves, with their PIN', async r => {
  const { a, mia } = await pair(r);
  await mia.act('begin', { time: '07:00', grace: 15 });
  await mia.call('invite', { name: 'Bo' });
  assert.deepEqual((await mia.call('erase', {})).d, { needsPin: true });
  const { cookie } = mia;
  assert.equal((await mia.call('erase', { pin: THEIR_PIN })).d.setup, true);
  mia.cookie = cookie;
  assert.equal((await mia.call('status')).status, 401);
  for (const [t, c] of [
    ['people', 'id'],
    ['devices', 'person'],
    ['subs', 'person'],
    ['events', 'person'],
    ['outbox', 'person'],
    ['invites', 'owner']
  ])
    assert.equal(await r.count(t, `${c} = ?`, mia.id), 0, t);
  assert.deepEqual(
    (await a.status()).contacts.map(c => c.name),
    ['Kim']
  );
  assert.deepEqual(a.news(), ['Mia is no longer your contact']);
});
using('an account cannot be deleted during an alert', async r => {
  const a = await r.alex();
  await a.act('sos');
  assert.match((await a.call('erase', { pin: PIN })).d.error, /Check in first/);
});
