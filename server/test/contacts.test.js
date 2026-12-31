// Who can be a contact, and what contacts with their own account can do to someone else's list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_CONTACTS, blank, upgrade } from '../src/tracks.js';
import { HOUR, MIN, Person, SITUATIONS, brief } from './helpers/person.js';

const names = p => p.s.contacts.map(c => c.name);
const pretend = n => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));

test('at most five contacts, however they are added', () => {
  assert.equal(MOST_CONTACTS, 5);
  const p = new Person({ contacts: ['Mia'] }),
    [mia] = p.s.contacts;
  p.act('contacts', { list: [mia, ...pretend(4)] });
  assert.match(p.refused('contacts', { list: [mia, ...pretend(5)] }), /up to 5/);
  assert.throws(() => p.joins('Sam', 9), /most contacts/);
  p.act('contacts', { list: [mia, ...pretend(3)] });
  p.joins('Sam', 9);
  assert.deepEqual(names(p), ['Mia', 'P0', 'P1', 'P2', 'Sam']);
});
test('nobody joins twice', () => assert.throws(() => new Person().joins('Mia again', 2), /already their contact/));
test('contacts need a name each, and names that differ', () => {
  const p = new Person({ contacts: [] });
  assert.match(p.refused('contacts', { list: [{ name: ' ' }] }), /each contact a name/);
  assert.match(p.refused('contacts', { list: [{ name: 'Ann' }, { name: 'ann' }] }), /different name/);
});
test('a real contact can be moved or removed, but not made up', () => {
  const p = new Person(),
    [mia, sam] = p.s.contacts;
  p.act('contacts', { list: [sam, { ...mia, name: 'Someone else' }] });
  assert.deepEqual(names(p), ['Sam', 'Mia']);
  assert.match(p.refused('contacts', { list: [{ user: 77, name: 'Eve' }] }), /has left/);
  assert.deepEqual(brief(p.act('contacts', { list: [mia] })), ['Sam removed']);
});
test('a new order is used for the next alert', () => {
  const p = new Person(),
    [mia, sam] = p.s.contacts;
  p.act('contacts', { list: [sam, mia] });
  assert.deepEqual(brief(p.act('sos')), ['Sam sos', 'Mia sos']);
});

test('a contact can leave, and the person is told', () => {
  const p = new Person();
  assert.deepEqual(brief(p.between('leave', 'Mia').sent), ['Alex left']);
  assert.deepEqual(names(p), ['Sam']);
  assert.match(p.between('leave', 'Nobody').error, /not their contact/);
});
// Kim, Lee and Mia, with an alert on since the first two were told.
const three = () => {
  const p = new Person({ contacts: ['Kim', 'Lee', 'Mia'] });
  return p.until(p.due + 36 * MIN);
};
test('a contact who leaves during an alert is told nothing more, and the others carry on in order', () => {
  const p = three(),
    link = p.linkOf('Kim');
  p.between('leave', 'Kim');
  assert.ok(p.alerting);
  assert.match(p.cannot('Kim', 'handle', { link }), /ended/);
  const { length } = p.sent;
  p.pass(20);
  assert.deepEqual([...new Set(p.sent.slice(length).map(m => m.to))], ['Lee', 'Mia']);
  assert.equal(p.sent.slice(length).find(m => m.kind === 'alert' && m.by === 'app').to, 'Mia');
  assert.deepEqual(brief(p.act('checkIn')), ['Lee clear text', 'Mia clear text']);
});
test('when the contact who was just alerted leaves, the next one is alerted at once', () => {
  const p = three();
  assert.deepEqual(brief(p.between('leave', 'Lee').sent), ['Alex left', 'Mia alert']);
});
test('when the contact who is handling it leaves, the next one is alerted at once', () => {
  const p = three();
  p.says('Kim', 'handle');
  assert.deepEqual(brief(p.between('leave', 'Kim').sent), ['Alex left', 'Lee again text']);
  assert.match(p.says('Lee', 'handle')[0].title, /Lee is handling it/);
});
test('when someone else is handling it, a contact leaving disturbs nobody', () => {
  const p = three();
  p.says('Kim', 'handle');
  assert.deepEqual(brief(p.between('leave', 'Lee').sent), ['Alex left']);
  p.pass(29);
  assert.equal(p.sent.at(-1).kind, 'left');
});
test('when the only contact leaves during an alert, the person is reminded instead', () => {
  const p = new Person({ contacts: ['Mia'] });
  p.until(p.due + 31 * MIN);
  p.between('leave', 'Mia');
  assert.equal(p.alerting, false);
  p.pass(1);
  assert.deepEqual(brief(p.sent.slice(-1)), ['Alex nobody']);
  p.act('checkIn');
  assert.equal(p.sent.at(-1).kind, 'nobody');
});
test("a contact can leave during a timer's alert, and the usual check-in stays the same", () => {
  const p = SITUATIONS['timer alert'](),
    { due } = p;
  assert.deepEqual(brief(p.between('leave', 'Mia').sent), ['Alex left', 'Sam alert']);
  assert.equal(p.due, due);
});
test('leaving stops messages that were still on their way to that contact', () => {
  const p = three();
  p.between('leave', 'Kim');
  assert.ok(p.sent.filter(m => m.to === 'Kim').every(m => m.stopped));
  assert.ok(p.sent.filter(m => m.to === 'Lee').every(m => !m.stopped));
});
test('an all clear can still be taken back after another contact has left, but not by one who has', () => {
  const p = three();
  p.says('Kim', 'safe');
  p.between('leave', 'Lee');
  assert.deepEqual(brief(p.says('Kim', 'undo')), ['Alex reopened']);
  const q = three(),
    link = q.linkOf('Kim');
  q.says('Kim', 'safe');
  q.between('leave', 'Kim');
  q.cannot('Kim', 'undo', { link });
});
test('a contact who comes back is a new contact, so old links stay closed', () => {
  const p = new Person();
  p.act('sos');
  const link = p.linkOf('Mia');
  p.between('leave', 'Mia');
  const id = p.ids.Mia ?? 0;
  p.joins('Mia', 2);
  assert.notEqual(p.s.contacts.at(-1).id, id);
  assert.ok(p.s.contacts.every((c, i, all) => all.findIndex(x => x.id === c.id) === i));
  assert.match(p.cannot('Mia', 'handle', { link }), /ended/);
});
test('changing the order or a name keeps who is who', () => {
  const p = new Person({ contacts: [{ name: 'Kim', app: true }, { name: 'Jo' }] }),
    [kim, jo] = p.s.contacts;
  p.act('contacts', { list: [{ ...jo, name: 'Joanna' }, kim, { name: 'New' }] });
  assert.deepEqual(
    p.s.contacts.map(c => [c.id, c.name]),
    [
      [jo.id, 'Joanna'],
      [kim.id, 'Kim'],
      [2, 'New']
    ]
  );
});
test('records saved before contacts had ids keep working, and so do links already sent', () => {
  const p = three(),
    link = p.linkOf('Lee');
  // The fields that the oldest live record has. No later one can be relied on.
  const kept =
    'name tz time grace contacts phase due next quick sos turn told opened texts cant alertedAt alertAt undo handler runs run seq last base ask';
  p.s = upgrade(
    Object.fromEntries(kept.split(' ').map(k => [k, k === 'contacts' ? p.s.contacts.map(({ id, ...c }) => c) : p.s[k]]))
  );
  assert.deepEqual([p.s.method, p.s.side, p.s.every], ['tap', null, 0]);
  p.says('Lee', 'handle', { link });
  p.joins('Zoe', 9);
  assert.deepEqual(
    p.s.contacts.map(c => c.id),
    [0, 1, 2, 3]
  );
});
test('a contact can ask if someone is OK once an hour, and is told when they answer', () => {
  const p = new Person();
  assert.deepEqual(brief(p.between('ask', 'Mia').sent), ['Alex ask']);
  assert.match(p.between('ask', 'Sam').error, /already been asked/);
  p.pass(59);
  assert.match(p.between('ask', 'Mia').error, /already been asked/);
  p.pass(1);
  assert.ok(!p.between('ask', 'Sam').error);
  assert.deepEqual(brief(p.act('checkIn')), ['Sam askOk']);
  assert.deepEqual(p.act('checkIn'), []);
  assert.equal(p.alerting, false);
});
test('ending a timer also answers "Are you OK?"', () => {
  const p = SITUATIONS['timer running']();
  p.between('ask', 'Mia');
  assert.deepEqual(brief(p.act('endTimer')), ['Mia askOk']);
});
test('someone who has left is not told the answer', () => {
  const p = new Person();
  p.between('ask', 'Mia');
  p.between('leave', 'Mia');
  assert.deepEqual(p.act('checkIn'), []);
});
test('"Are you OK?" is refused when it is turned off, during an alert, and from a stranger', () => {
  const p = new Person();
  assert.match(p.between('ask', 'Nobody').error, /not their contact/);
  p.act('asks', { on: false });
  assert.match(p.between('ask', 'Mia').error, /turned off/);
  p.act('asks', { on: true });
  p.act('sos');
  assert.match(p.between('ask', 'Mia').error, /active alert/);
});
test('how the person checks in is one of two choices', () =>
  assert.match(new Person().refused('method', { method: 'face' }), /Choose how/));
test('a contact added while an older version ran gets an id of their own', () => {
  const s = upgrade({ ...blank('Alex', 'UTC'), contacts: [{ id: 2, name: 'Mia' }, { name: 'Sam' }], ids: 3 });
  assert.deepEqual([s.contacts.map(c => c.id), s.ids], [[2, 3], 4]);
  assert.deepEqual(upgrade(s), s);
});
