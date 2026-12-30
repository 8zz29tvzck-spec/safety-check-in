// Who can be a contact, and what contacts with their own account can do to someone else's list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_CONTACTS } from '../src/tracks.js';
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
  assert.deepEqual(brief(p.act('sos')), ['Sam sos']);
});

test('a contact can leave, and the person is told', () => {
  const p = new Person();
  assert.deepEqual(brief(p.between('leave', 'Mia').sent), ['Alex left']);
  assert.deepEqual(names(p), ['Sam']);
  assert.match(p.between('leave', 'Nobody').error, /not their contact/);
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
