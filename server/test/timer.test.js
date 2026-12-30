// A timer runs beside the usual check-ins, and neither may disturb the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MIN, Person, brief, clock } from './helpers/person.js';

function timed(minutes, passed = 0, options) {
  const p = new Person(options);
  p.act('startTimer', { minutes });
  p.from = p.now;
  return p.pass(passed);
}
// A timer that runs out just after a check-in is missed.
function both(minutes, until) {
  const p = new Person();
  p.was = p.due;
  p.until(p.due - 5 * MIN);
  p.act('startTimer', { minutes });
  return p.until(p.was + until * MIN);
}

test('a timer that is not ended alerts contacts, while the usual check-in stays the same', () => {
  const p = timed(60),
    { due } = p;
  p.pass(96);
  assert.deepEqual(p.log(p.from), [
    '50 Alex reminder',
    '60 Alex alarm',
    '85 Alex last',
    '90 Mia alert',
    '92 Mia alert text',
    '95 Sam alert'
  ]);
  assert.equal(p.due, due);
  assert.deepEqual(brief(p.act('checkIn')), ['Mia clear text', 'Sam clear text']);
  assert.equal(p.timer, null);
  assert.equal(p.due, due);
});
test('messages about a timer say so', () => {
  const p = timed(60, 91),
    title = kind => p.sent.find(m => m.kind === kind).title;
  assert.equal(title('reminder'), 'Your timer ends soon');
  assert.match(p.sent.find(m => m.kind === 'alarm').body, /timer ended at/);
  assert.equal(title('alert'), "Alex didn't end a timer");
});
test('ending a timer sends nothing more', () => {
  const p = timed(60, 30);
  p.act('endTimer');
  p.pass(120);
  assert.deepEqual(p.log(p.from), []);
});
test('checking in leaves a timer that is still running alone', () => {
  const p = timed(60, 51),
    { due } = p.timer;
  p.act('checkIn');
  assert.equal(p.timer.due, due);
});
test('answering a missed check-in leaves a running timer alone, and stops only its own messages', () => {
  const p = both(120, 6);
  p.act('checkIn');
  assert.ok(p.timer);
  assert.deepEqual(
    p.sent.filter(m => m.stopped).map(m => m.kind),
    ['reminder', 'alarm']
  );
  assert.equal(p.due, p.was + DAY);
  const from = p.now;
  p.until(p.was + 116 * MIN);
  assert.deepEqual(p.log(p.was, from + 1), ['105 Alex reminder', '115 Alex alarm']);
});
test('one tap answers a missed check-in and a finished timer together', () => {
  const p = both(30, 27);
  p.act('checkIn');
  assert.equal(p.timer, null);
  p.pass(120);
  assert.ok(p.sent.every(m => m.to === 'Alex'));
});
test('ending the timer leaves a missed check-in waiting for its own answer', () => {
  const p = both(30, 26);
  p.act('endTimer');
  p.pass(5);
  assert.ok(p.alerting);
});
test('a second alert is not started while contacts are already dealing with one', () => {
  const p = both(30, 70),
    alerts = p.sent.filter(m => m.kind === 'alert' && m.by === 'app');
  assert.deepEqual(
    alerts.map(m => m.to),
    ['Mia', 'Sam']
  );
  assert.ok(p.alerting);
  assert.equal(p.timer, null);
  assert.ok(p.history.includes('Your contacts were already alerted, so we did not start a second alert'));
});
test("a check-in missed during a timer's alert does not start a second alert either", () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 5 * HOUR);
  p.act('startTimer', { minutes: 240 });
  p.until(due + 31 * MIN);
  assert.equal(p.sent.filter(m => m.to === 'Mia' && m.kind === 'alert' && m.by === 'app').length, 1);
  assert.equal(p.due, due + DAY);
  assert.ok(p.alerting);
});
test("a timer's all clear can be taken back, and nothing else changes", () => {
  const p = timed(30, 61);
  p.says('Mia', 'safe');
  assert.equal(p.timer, null);
  p.act('settings', { time: '07:00', grace: 15 });
  p.pass(1);
  p.says('Mia', 'undo');
  assert.ok(p.alerting);
  assert.equal(clock(p.due), '7:00 am');
});
test('a new timer cannot be stopped from an old link', () => {
  const p = timed(30, 61),
    link = p.linkOf('Mia');
  p.says('Mia', 'safe');
  p.act('startTimer', { minutes: 60 });
  assert.match(p.cannot('Mia', 'undo', { link }), /ended/);
});

test('undoing the all clear on a check-in keeps a timer that was started since', () => {
  const p = new Person(),
    was = p.due;
  p.until(was + 31 * MIN);
  p.says('Mia', 'safe');
  p.act('startTimer', { minutes: 60 });
  const { due } = p.timer;
  p.pass(1);
  p.says('Mia', 'undo');
  assert.ok(p.alerting);
  assert.equal(p.timer.due, due);
  assert.equal(p.due, was);
});
test("changing the schedule closes the undo of an all clear, so it can't bring back the old schedule", () => {
  const p = new Person();
  p.until(p.due + 31 * MIN);
  const link = p.linkOf('Mia');
  p.says('Mia', 'safe');
  p.act('settings', { time: '07:30', grace: 15 });
  p.cannot('Mia', 'undo', { link });
  assert.equal(clock(p.due), '7:30 am');
});

test('more time moves only this check-in, up to two hours', () => {
  const p = new Person(),
    { due } = p;
  p.act('postpone', { minutes: 60 });
  assert.equal(p.due, due + HOUR);
  p.act('postpone', { minutes: 120 });
  assert.equal(p.due, due + 2 * HOUR); // counted from the usual time, so it can't be put off again and again
  for (const minutes of [0, 45, 180, 240, -30, 'x'])
    assert.match(p.refused('postpone', { minutes }), /how much more time/);
  p.until(p.due - 5 * MIN);
  p.act('checkIn');
  assert.equal(p.due, due + DAY);
});
test('more time after the alarm stops the alert until the new time', () => {
  const p = new Person(),
    { due } = p;
  p.until(due + 6 * MIN);
  p.act('postpone', { minutes: 60 });
  p.until(due + 70 * MIN);
  assert.deepEqual(p.log(due), ['-10 Alex reminder', '0 Alex alarm', '50 Alex reminder', '60 Alex alarm']);
  assert.ok(p.sent.slice(0, 2).every(m => m.stopped));
});
test('a check-in cannot be moved to a time that has passed', () => {
  const p = new Person({ grace: 60 });
  p.until(p.due + 30 * MIN);
  assert.match(p.refused('postpone', { minutes: 30 }), /already passed/);
  p.act('postpone', { minutes: 60 });
});
test('more time on a timer is added to when it ends, up to 24 hours ahead', () => {
  const p = timed(240),
    { due } = p.timer;
  p.act('addTime');
  assert.equal(p.timer.due, due + 30 * MIN);
  while (p.timer.due + 30 * MIN <= p.now + DAY) p.act('addTime');
  assert.equal(p.timer.due, p.now + DAY);
  assert.match(p.refused('addTime'), /up to 24 hours/);
});
test('more time on a timer that has just run out stops its alert', () => {
  const p = timed(30, 40);
  p.act('addTime');
  assert.deepEqual(p.pass(15).log(p.from, p.from + 41 * MIN), ['50 Alex reminder']);
});
test('a timer runs for one of the lengths on the list', () => {
  for (const minutes of [30, 60, 120, 240]) assert.equal(timed(minutes).timer.due, timed(minutes).now + minutes * MIN);
  for (const minutes of [0, 45, 1440, 'x', undefined])
    assert.match(new Person().refused('startTimer', { minutes }), /how long/);
});
