// Quick tests must never hide a real check-in, and a call for help must always get through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, Person, brief } from './helpers/person.js';

const during = (p, minutes = 6) => {
  p.act('quickTest');
  return p.pass(minutes);
};

test('a quick test runs every step in about seven minutes, marked as a test', () => {
  const p = new Person({ contacts: [{ name: 'Kim', app: true }, { name: 'Jordan' }] }),
    from = p.now;
  during(p, 7);
  assert.deepEqual(p.log(from), [
    '1 Alex reminder TEST',
    '2 Alex alarm TEST',
    '4 Alex last TEST',
    '5 Kim alert TEST',
    '6 Kim alert TEST text',
    '7 Jordan alert TEST text'
  ]);
});
test('a quick test ends by itself after 15 minutes, and the contacts it reached are told', () => {
  const p = new Person(),
    { due, now } = p;
  during(p, 60);
  assert.equal(p.alerting, false);
  assert.equal(p.due, due);
  assert.deepEqual(p.log(now, now + 15 * MIN), [
    '15 Mia testOver TEST text',
    '15 Sam testOver TEST text',
    '15 Alex testOver TEST'
  ]);
});
test('a forgotten quick test does not stop the next real alert', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 60 * MIN);
  during(p, 91);
  assert.deepEqual(p.log(due, due), ['0 Alex alarm', '25 Alex last', '30 Mia alert']);
});
test('a quick test is refused when a real reminder is less than 15 minutes away', () => {
  const p = new Person();
  new Person().until(p.due - 25 * MIN).act('quickTest');
  p.until(p.due - 24 * MIN);
  assert.match(p.refused('quickTest'), /check-in is too close/);
});
test('checking in ends a quick test, and tells the contacts it reached', () => {
  const p = new Person(),
    { due } = p;
  during(p);
  assert.deepEqual(brief(p.act('checkIn')), ['Mia clear TEST text']);
  assert.equal(p.due, due);
});
const ENDINGS = {
  'checking in': p => p.act('checkIn'),
  waiting: p => p.pass(10),
  'a contact saying safe': p => p.says('Mia', 'safe')
};
for (const [how, end] of Object.entries(ENDINGS)) {
  test(`ending a quick test by ${how} goes back to a pause`, () => {
    const p = new Person();
    p.act('pause', { hours: 72 });
    const until = p.now + 72 * 60 * MIN;
    during(p);
    assert.ok(p.alerting);
    end(p);
    const { length } = p.sent;
    p.until(until - MIN);
    assert.equal(p.sent.length, length); // still paused
    p.refused('begin');
    assert.deepEqual(p.act('resume'), []);
  });
}
test('a quick test keeps a check-in that was moved', () => {
  const p = new Person();
  p.act('postpone', { minutes: 60 });
  const { due } = p;
  during(p, 3);
  p.act('checkIn');
  assert.equal(p.due, due);
});

const inOrder = (...a) => {
  const p = new Person(...a);
  p.act('helpOrder', { all: false });
  return p;
};
test('get help now alerts every contact at once', () => {
  const p = new Person({ contacts: ['Mia', 'Sam', { name: 'Kim' }] }),
    { now } = p;
  assert.deepEqual(brief(p.act('sos')), ['Mia sos', 'Sam sos', 'Kim sos text']);
  p.opens('Sam');
  p.pass(11);
  // Then each is reminded in turn until someone takes it on.
  assert.deepEqual(p.log(now, now + 1), ['2 Mia sos text', '5 Mia again text', '10 Sam again']);
});
test('get help now can go to contacts in order instead', () => {
  const p = inOrder(),
    { now } = p;
  assert.deepEqual(brief(p.act('sos')), ['Mia sos']);
  p.pass(6);
  assert.deepEqual(p.log(now, now + 1), ['2 Mia sos text', '5 Sam sos']);
  p.act('checkIn');
  p.act('helpOrder', { all: true });
  assert.deepEqual(brief(p.act('sos')), ['Mia sos', 'Sam sos']);
});
test('a missed check-in still goes to contacts in order', () => {
  const p = new Person();
  p.until(p.due + 31 * MIN);
  assert.deepEqual(brief(p.sent.filter(m => m.to !== 'Alex')), ['Mia alert']);
});
test('when everyone was told at once, one who can not help does not hurry the others', () => {
  for (const who of ['Mia', 'Sam']) {
    const p = new Person();
    p.act('sos');
    p.pass(1);
    assert.deepEqual(p.says(who, 'cant'), []);
    const { now } = p,
      other = who === 'Mia' ? 'Sam' : 'Mia';
    p.pass(4);
    assert.ok(p.log(now, now + 1).includes(`4 ${other} again text`));
  }
});
test('when everyone was told at once, all of them hear who is handling it and that it is over', () => {
  const p = new Person({ contacts: ['Mia', 'Sam', 'Lee'] });
  p.act('sos');
  assert.deepEqual(brief(p.says('Sam', 'handle')), ['Mia handling text', 'Lee handling text', 'Alex handling']);
  assert.deepEqual(
    p.act('checkIn').map(m => `${m.to} ${m.kind}`),
    ['Mia clear', 'Sam clear', 'Lee clear']
  );
});
test('help during an alert or a timer also reaches contacts who were not told yet', () => {
  const p = new Person();
  p.until(p.due + 31 * MIN);
  assert.deepEqual(brief(p.act('sos')), ['Mia sos text', 'Sam sos']);
  const t = new Person();
  t.act('startTimer', { minutes: 30 });
  t.pass(61);
  assert.deepEqual(brief(t.act('sos')), ['Mia sos text', 'Sam sos']);
});
test('help for everyone while a contact is handling it: if they then drop out, the next contact is alerted now', () => {
  for (const drop of [p => p.says('Mia', 'cant'), p => p.between('leave', 'Mia').sent]) {
    const p = new Person();
    p.until(p.due + 31 * MIN);
    p.says('Mia', 'handle');
    assert.deepEqual(brief(p.act('sos')), ['Mia sos', 'Sam sos']);
    assert.ok(brief(drop(p)).some(m => m.startsWith('Sam again')));
  }
});
test('who hears first is one of two choices', () =>
  assert.match(new Person().refused('helpOrder', { all: 'maybe' }), /Choose who/));
test('get help now works while a timer runs, and leaves the timer running', () => {
  const p = inOrder();
  p.act('startTimer', { minutes: 30 });
  assert.deepEqual(brief(p.act('sos')), ['Mia sos']);
  assert.ok(p.timer);
});
test('get help now with no contacts says what to do instead', () =>
  assert.match(new Person({ contacts: [] }).refused('sos'), /call 000/));
test('help during an alert goes to everyone already told', () => {
  const p = new Person();
  p.until(p.due + 37 * MIN);
  assert.deepEqual(brief(p.act('sos')), ['Mia sos text', 'Sam sos text']);
  assert.match(p.refused('sos'), /already been told/);
  const { now } = p;
  p.pass(5);
  assert.deepEqual(p.log(now, now + 1), ['5 Mia again text']); // and it carries on from there
});
test('help during a quick test is real, and never ends by itself', () => {
  const p = inOrder();
  during(p);
  assert.deepEqual(brief(p.act('sos')), ['Mia sos text']);
  const { length } = p.sent;
  p.pass(60);
  const after = p.sent.slice(length);
  assert.ok(p.alerting);
  assert.ok(after.length > 5);
  assert.ok(after.every(m => !m.quick && m.kind !== 'testOver'));
});
test('help while a contact is handling it tells them, and they keep handling it', () => {
  const p = inOrder();
  p.until(p.due + 31 * MIN);
  p.says('Mia', 'handle');
  p.pass(20);
  assert.deepEqual(brief(p.act('sos')), ['Mia sos']);
  const { now } = p;
  p.pass(30);
  assert.deepEqual(p.log(now, now + 1), ['2 Mia sos text', '30 Mia update']);
});
test('help asks a contact who could not help before', () => {
  const p = inOrder();
  p.until(p.due + 31 * MIN);
  p.says('Mia', 'cant');
  assert.deepEqual(brief(p.act('sos')), ['Mia sos', 'Sam sos text']);
  const { length } = p.sent;
  p.pass(11);
  assert.ok(p.sent.slice(length).some(m => m.to === 'Mia'));
});
test("help during a timer's alert goes to the contacts on that alert", () => {
  const p = inOrder(),
    { due } = p;
  p.act('startTimer', { minutes: 30 });
  p.pass(61);
  const link = p.linkOf('Mia');
  assert.deepEqual(brief(p.act('sos')), ['Mia sos text']);
  assert.equal(p.linkOf('Mia'), link);
  assert.equal(p.due, due);
});
test('asking for help twice says contacts know, and sends nothing more', () => {
  const p = new Person();
  p.act('sos');
  assert.match(p.refused('sos'), /already been told you need help/);
});
test('checking in after asking for help goes back to the usual check-ins', () => {
  const p = new Person(),
    { due } = p;
  p.act('sos');
  p.act('checkIn');
  assert.equal(p.due, due);
  assert.equal(p.alerting, false);
});
