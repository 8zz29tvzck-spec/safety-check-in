// What happens when someone doesn't check in: who is told, in what order, and what each contact can do about it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MIN, Person, brief, clock } from './helpers/person.js';

// Kim has the app, Jordan doesn't. Both are pretend.
const PRETEND = [{ name: 'Kim', app: true }, { name: 'Jordan' }];
// Someone whose alert has been on for a while.
function alerted(minutes = 1, options) {
  const p = new Person(options);
  p.until(p.due + (30 + minutes) * MIN);
  p.was = p.due;
  return p;
}
const lately = (p, minutes) => {
  const from = p.now + 1;
  p.pass(minutes);
  return p.log(p.was, from);
};

test('a missed check-in warns the person, then alerts each contact in turn', () => {
  const p = new Person({ contacts: PRETEND }),
    { due } = p;
  p.until(due + 41 * MIN);
  assert.equal(clock(due), '9:00 am');
  assert.deepEqual(p.log(due), [
    '-10 Alex reminder',
    '0 Alex alarm',
    '25 Alex last',
    '30 Kim alert',
    '32 Kim alert text',
    '35 Jordan alert text',
    '40 Kim again text'
  ]);
});
for (const grace of [15, 60])
  test(`contacts are alerted after the ${grace} minutes the person chose`, () => {
    const p = new Person({ grace }),
      { due } = p;
    p.until(due + (grace + 1) * MIN);
    assert.deepEqual(p.log(due), ['-10 Alex reminder', '0 Alex alarm', `${grace - 5} Alex last`, `${grace} Mia alert`]);
  });
test('the warning says who will be alerted and when', () => {
  const p = new Person();
  p.until(p.due);
  assert.match(p.sent.at(-1).body, /9:00 am check-in.*alert Mia at 9:30 am/);
});
test('repeats slow to hourly after two hours, and never stop', () => {
  const p = alerted(0),
    at = p.sent.at(-1).at;
  p.pass(26 * 60);
  const times = [...new Set(p.sent.filter(m => m.kind === 'again').map(m => (m.at - at) / MIN))],
    gaps = times.slice(1).map((t, i) => t - times[i]);
  assert.ok(
    gaps.slice(0, 20).every(g => g === 5),
    gaps.join()
  );
  assert.ok(times.filter(t => t > 125).length >= 23);
  assert.ok(
    gaps.slice(-22).every(g => g === 60),
    gaps.join()
  );
});
test('every message has its own number', () => {
  const p = alerted(60);
  assert.equal(new Set(p.sent.map(m => m.id)).size, p.sent.length);
});
test('checking in on time sends nothing more, and the next one is a day later', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 5 * MIN);
  assert.deepEqual(p.act('checkIn'), []);
  assert.equal(p.due, due + DAY);
  p.until(due + 2 * HOUR);
  assert.deepEqual(p.log(due), ['-10 Alex reminder']);
});
test('a check-in up to an hour early counts, and nothing is sent for that one', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - HOUR);
  assert.deepEqual(p.act('checkIn'), []);
  assert.equal(p.due, due + DAY);
  p.act('checkIn'); // a second tap changes nothing
  assert.equal(p.due, due + DAY);
  p.until(due + DAY - MIN);
  assert.deepEqual(p.log(due + DAY), ['-10 Alex reminder']);
});
test('a check-in more than an hour early leaves the next one as it was', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 61 * MIN);
  p.act('checkIn');
  assert.equal(p.due, due);
});
test('an early check-in counts for a check-in that was moved, and for one every few hours', () => {
  const moved = new Person(),
    { due } = moved;
  moved.act('postpone', { minutes: 120 });
  moved.until(due + 30 * MIN); // the usual time has passed, and the moved one is 90 minutes away
  moved.act('checkIn');
  assert.equal(moved.due, due + 2 * HOUR);
  moved.pass(30);
  moved.act('checkIn');
  assert.equal(moved.due, due + DAY);
  const often = new Person({ every: 4 }),
    first = often.due;
  often.until(first - 50 * MIN);
  often.act('checkIn');
  assert.equal(often.due, first + 4 * HOUR);
});
test('any check-in counts for one due in the next hour: after a pause, a call for help or a timer', () => {
  for (const before of [
    p => p.act('pause', { hours: 24 }),
    p => p.act('sos'),
    p => {
      p.act('startTimer', { minutes: 30 });
      p.until(p.due - 25 * MIN);
    }
  ]) {
    const p = new Person(),
      { due } = p;
    p.until(due - (before.length && String(before).includes('startTimer') ? 57 : 40) * MIN);
    before(p);
    p.act('checkIn');
    assert.equal(p.due, due + DAY, String(before));
  }
});
test('being said safe by a contact does not count as a check-in', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 40 * MIN);
  p.act('sos');
  p.says('Mia', 'safe');
  assert.equal(p.due, due);
});
test('an early check-in does not cancel the one that is due', () => {
  const p = new Person(),
    { due } = p;
  p.act('checkIn');
  assert.equal(p.due, due);
});
test('checking in after the alarm, before anyone is alerted, tells no contact', () => {
  const p = new Person();
  p.until(p.due + 27 * MIN);
  assert.deepEqual(p.act('checkIn'), []);
  p.pass(120);
  assert.ok(p.sent.every(m => m.to === 'Alex'));
});
test('checking in during an alert tells only the contacts who were alerted, and stops what is waiting', () => {
  const p = alerted(1);
  assert.deepEqual(brief(p.act('checkIn')), ['Mia clear text']);
  assert.equal(p.alerting, false);
  assert.ok(p.sent.filter(m => m.kind !== 'clear').every(m => m.stopped));
  p.pass(60);
  assert.equal(p.sent.at(-1).kind, 'clear');
});

test('after an outage the person still gets a warning before contacts', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 11 * MIN)
    .outage(311)
    .pass(12);
  assert.deepEqual(p.log(due), ['300 Alex alarm', '305 Alex last', '310 Mia alert', '312 Mia alert text']);
});
test('an outage part way through still leaves time to answer', () => {
  const p = new Person(),
    { due } = p;
  p.until(due + MIN)
    .outage(89)
    .pass(6);
  assert.deepEqual(p.log(due, due + 2 * MIN), ['90 Alex last', '95 Mia alert']);
});
test('a server that is two minutes late changes nothing, and three minutes late gives a full warning', () => {
  for (const [late, times] of [
    [2, ['2 Alex alarm', '25 Alex last', '30 Mia alert']],
    [3, ['3 Alex alarm', '25 Alex last', '30 Mia alert']],
    [23, ['23 Alex alarm', '28 Alex last', '33 Mia alert']]
  ]) {
    const p = new Person(),
      { due } = p;
    p.until(due - MIN)
      .outage(late + 1)
      .until(due + 33 * MIN);
    assert.deepEqual(p.log(due, due).slice(0, 3), times);
  }
});
test('an outage just before the alert moves the alert, but not a delay of two minutes', () => {
  for (const [late, at] of [
    [2, 30],
    [3, 33]
  ]) {
    const p = new Person(),
      { due } = p;
    p.until(due + 24 * MIN)
      .outage(late + 1)
      .until(due + 40 * MIN);
    assert.equal(
      p.log(due).find(x => /Mia alert$/.test(x)),
      `${at} Mia alert`
    );
  }
});

test('a notification that is not opened is followed by a text two minutes later', () => {
  const p = alerted(4);
  assert.deepEqual(p.log(p.was, p.was + 30 * MIN), ['30 Mia alert', '32 Mia alert text']);
});
test('opening the notification saves the text, and later messages come by app', () => {
  const p = alerted(1);
  p.opens('Mia');
  assert.deepEqual(lately(p, 10), ['35 Sam alert', '37 Sam alert text', '40 Mia again']);
});
test('a contact without the app gets a text straight away', () => {
  const p = new Person({ contacts: [{ name: 'Jordan' }] });
  assert.deepEqual(brief(p.act('sos')), ['Jordan sos text']);
  assert.deepEqual(p.pass(4).log(p.now).length, 1);
});
test('an all clear goes by app only to someone who opened the alert', () => {
  const p = alerted(6);
  p.opens('Mia');
  assert.deepEqual(brief(p.act('checkIn')), ['Mia clear', 'Sam clear text']);
});

test('a contact who is handling it is asked for news, then the next contact is alerted', () => {
  const p = alerted(2);
  assert.deepEqual(brief(p.says('Mia', 'handle')), ['Alex handling']);
  assert.deepEqual(lately(p, 41), ['62 Mia update', '64 Mia update text', '72 Sam alert', '72 Alex silent']);
});
test('saying it again, or giving news, starts the half hour again', () => {
  const p = alerted(2);
  p.says('Mia', 'handle');
  p.pass(31);
  assert.deepEqual(p.says('Mia', 'handle'), []);
  assert.deepEqual(lately(p, 31), ['93 Mia update']);
  assert.deepEqual(brief(p.says('Mia', 'news', { news: 'On my way' })), ['Alex news']);
  assert.deepEqual(lately(p, 29), []);
  assert.deepEqual(lately(p, 1), ['124 Mia update']);
});
test('news goes to the person and the other contacts who were told', () => {
  const p = alerted(6);
  p.says('Mia', 'handle');
  const sent = p.says('Mia', 'news', { news: "I'm there now" });
  assert.deepEqual(brief(sent), ['Sam news text', 'Alex news']);
  assert.ok(sent.every(m => m.title === "Mia: I'm there now"));
});
test('two contacts cannot both handle it, and the other is told', () => {
  const p = alerted(6);
  assert.deepEqual(brief(p.says('Sam', 'handle')), ['Mia handling text', 'Alex handling']);
  assert.match(p.cannot('Mia', 'handle'), /Sam is already handling this/);
});
test('only the contact who is handling it can give news, and only the news on the list', () => {
  const p = alerted(6);
  assert.match(p.cannot('Mia', 'news', { news: 'On my way' }), /handling it/);
  p.says('Mia', 'handle');
  assert.match(p.cannot('Sam', 'news', { news: 'On my way' }), /handling it/);
  assert.match(p.cannot('Mia', 'news', { news: 'Buy this' }), /Choose an update/);
});
test('someone else cannot hand it over while a contact is handling it', () => {
  const p = alerted(6);
  p.says('Mia', 'handle');
  assert.match(p.cannot('Sam', 'cant'), /Someone else is handling this/);
  assert.deepEqual(lately(p, 20), []); // nobody else is disturbed, because Mia is still on it
});

test("a contact who can't help passes it on at once", () => {
  const p = alerted(1);
  assert.deepEqual(brief(p.says('Mia', 'cant')), ['Sam alert']);
  assert.deepEqual(p.says('Mia', 'cant'), []); // tapping again changes nothing
  assert.ok(lately(p, 30).every(x => !/Mia/.test(x)));
});
test('the contact who is handling it can pass it on too', () => {
  const p = alerted(1);
  p.says('Mia', 'handle');
  assert.deepEqual(brief(p.says('Mia', 'cant')), ['Sam alert', 'Alex dropped']);
});
test("someone who was alerted earlier can say they can't help without starting the next message early", () => {
  const p = alerted(6);
  assert.deepEqual(p.says('Mia', 'cant'), []);
  assert.deepEqual(lately(p, 5), ['37 Sam alert text', '40 Sam again text']);
});
test('when nobody can help, everyone is tried again after five minutes', () => {
  const p = alerted(1);
  p.says('Mia', 'cant');
  assert.deepEqual(p.says('Sam', 'cant'), []);
  assert.deepEqual(lately(p, 4), []);
  assert.deepEqual(lately(p, 1), ['36 Mia again']);
  assert.deepEqual(lately(p, 5), ['38 Mia again text', '41 Sam again']);
});
test("a contact who couldn't help can change their mind", () => {
  const p = alerted(1);
  p.says('Mia', 'cant');
  p.says('Mia', 'handle');
  assert.deepEqual(lately(p, 29), []);
  assert.deepEqual(brief(p.says('Mia', 'cant')), ['Sam again text', 'Alex dropped']);
});

test('a contact saying the person is safe ends the alert and tells everyone', () => {
  const p = alerted(6);
  assert.deepEqual(brief(p.says('Mia', 'safe')), ['Sam clearBy text', 'Alex clearBy']);
  assert.equal(p.alerting, false);
  assert.equal(p.due, p.was + DAY);
});
test('an all clear can be taken back for 30 minutes, by the contact who gave it', () => {
  const p = alerted(6);
  p.says('Mia', 'safe');
  assert.match(p.cannot('Sam', 'undo'), /no longer/);
  p.pass(30);
  assert.deepEqual(brief(p.says('Mia', 'undo')), ['Sam reopened text', 'Alex reopened']);
  assert.ok(p.alerting);
  assert.deepEqual(lately(p, 40), ['96 Mia update', '98 Mia update text', '106 Sam again text', '106 Alex silent']);
});
test('an all clear cannot be taken back after 30 minutes', () => {
  const p = alerted(6);
  p.says('Mia', 'safe');
  p.pass(31);
  assert.match(p.cannot('Mia', 'undo'), /no longer/);
});
test('taking back an all clear stops the messages about it', () => {
  const p = alerted(6),
    clear = p.says('Mia', 'safe').map(m => m.id);
  p.says('Mia', 'undo');
  assert.ok(p.sent.filter(m => clear.includes(m.id)).every(m => m.stopped));
});
test('a contact who was never alerted cannot act', () => {
  const p = alerted(1);
  assert.match(p.cannot('Sam', 'safe', { link: p.linkOf('Mia') }), /ended/);
});
test('nobody can act on an alert that is over', () => {
  const p = alerted(1),
    link = p.linkOf('Mia');
  p.act('checkIn');
  for (const action of ['handle', 'cant', 'safe', 'undo']) assert.ok(p.cannot('Mia', action, { link }));
});
test("an answer that isn't on the list is refused", () =>
  assert.match(alerted(1).cannot('Mia', 'constructor'), /Unknown/));

test('with no contacts, the person is reminded every hour and nobody else is told', () => {
  const p = new Person({ contacts: [] }),
    { due } = p;
  p.until(due + 151 * MIN);
  assert.deepEqual(p.log(due), [
    '-10 Alex reminder',
    '0 Alex alarm',
    '25 Alex last',
    '30 Alex nobody',
    '90 Alex nobody',
    '150 Alex nobody'
  ]);
  assert.match(p.sent[1].body, /no contacts/);
  assert.equal(p.alerting, false);
});
test('texts leave room for a link in one part', () => {
  const p = alerted(60, { name: 'Maximiliana', contacts: [{ name: 'Christopher' }, { name: 'Jo' }] }),
    texts = p.sent.filter(m => m.to !== 'Alex');
  assert.ok(texts.length > 5);
  for (const m of texts) assert.ok(`${m.title}. ${m.body}`.length <= 120, m.title);
});

// Three contacts who all know, and Sam is handling it.
function handled() {
  const p = alerted(11, { contacts: ['Mia', 'Sam', 'Lee'] });
  p.says('Sam', 'handle');
  return p;
}
test('when the person helping drops out, everyone who thought they were helping is told', () => {
  const p = handled();
  assert.deepEqual(
    brief(p.says('Sam', 'cant')).map(x => x.replace(' text', '')),
    ['Lee again', 'Mia dropped', 'Alex dropped']
  );
  assert.match(p.sent.at(-2).title, /Sam is no longer handling it/);
  p.says('Mia', 'handle');
});
test('when the person helping leaves, the other contacts are told', () => {
  const p = handled();
  assert.deepEqual(
    brief(p.between('leave', 'Sam').sent).map(x => x.replace(' text', '')),
    ['Alex left', 'Lee again', 'Mia dropped']
  );
});
test('when the person helping stops answering, the other contacts are told there is no update', () => {
  const p = handled(),
    from = p.now + 1;
  p.pass(41);
  const after = p.sent.filter(m => m.at >= from && m.kind !== 'update').map(m => `${m.to} ${m.kind}`);
  assert.deepEqual(after, ['Lee again', 'Mia silent', 'Alex silent']);
  assert.match(p.sent.findLast(m => m.kind === 'silent').title, /No update from Sam/);
  p.says('Sam', 'handle'); // and Sam can still take it back up
});
test('when everyone has said they can not help, and then the last one drops out, the others are told', () => {
  const p = alerted(6);
  p.says('Mia', 'cant');
  p.says('Sam', 'handle');
  assert.deepEqual(
    brief(p.says('Sam', 'cant')).map(x => x.replace(' text', '')),
    ['Mia dropped', 'Alex dropped']
  );
});
test("someone who wasn't handling it can say they can't help without anyone else being told", () => {
  const p = handled();
  p.cannot('Mia', 'cant');
  const q = alerted(1);
  q.says('Mia', 'cant');
  assert.ok(!q.sent.some(m => m.kind === 'dropped'));
});
