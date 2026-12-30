// A pause, an all clear and a change of settings must each do only what they say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { actions as contactActions, clockText } from '../src/rules.js';
import { actions, advanceAll, anyLive, blank, nextStep, onRun, planFor, running } from '../src/tracks.js';
const MIN = 60000,
  HOUR = 60 * MIN,
  T0 = Date.parse('2026-12-27T10:00:00Z'); // 9 pm in Sydney
function person(extra = {}) {
  const s = {
    ...blank('Alex', 'Australia/Sydney'),
    contacts: [
      { name: 'Mia', app: true, user: 2 },
      { name: 'Sam', app: true, user: 3 }
    ]
  };
  assert.ok(!actions.begin(s, T0, { time: '09:00', grace: 30, ...extra }).error);
  return s;
}
function pass(s, from, to) {
  const sent = [];
  for (let t = from; t <= to; t += MIN)
    if (nextStep(s) <= t) {
      const o = advanceAll(s, t);
      s = o.state;
      sent.push(...o.messages);
    }
  return { s, sent };
}

const act = (s, name, now, extra) => {
  const o = actions[name](s, now, extra || {});
  assert.ok(!o.error, o.error);
  return o;
};
const contact = (s, run, now, action) => onRun(s, run, t => contactActions.contact(t, now, { i: 0, action }));

test('answering a timer keeps a pause', () => {
  let s = person();
  act(s, 'pause', T0, { hours: 72 });
  const until = s.pausedUntil;
  act(s, 'startTimer', T0, { minutes: 30 });
  s = pass(s, T0, T0 + 31 * MIN).s;
  act(s, 'checkIn', T0 + 32 * MIN);
  assert.equal(running(s), false);
  assert.equal(s.phase, 'paused');
  assert.equal(s.pausedUntil, until);
});
test('checking in with only a pause to answer still ends the pause', () => {
  const s = person();
  act(s, 'pause', T0, { hours: 72 });
  act(s, 'checkIn', T0 + HOUR);
  assert.equal(s.phase, 'wait');
});
test('a contact cannot restart an alert after the person has checked in', () => {
  let s = person();
  s = pass(s, s.next, s.due + 31 * MIN).s;
  const run = s.run,
    now = s.due + 32 * MIN;
  contact(s, run, now, 'safe');
  act(s, 'checkIn', now + MIN);
  assert.equal(contact(s, run, now + 5 * MIN, 'undo'), null);
  assert.equal(anyLive(s), false);
});
for (const how of ['checkIn', 'endTimer'])
  test(`a contact cannot restart a timer's alert after ${how}`, () => {
    let s = person();
    act(s, 'startTimer', T0, { minutes: 30 });
    s = pass(s, T0, T0 + 61 * MIN).s;
    const run = s.side.run,
      now = T0 + 62 * MIN;
    contact(s, run, now, 'safe');
    actions[how](s, now + MIN, {});
    assert.equal(how === 'checkIn' ? contact(s, run, now + 5 * MIN, 'undo') : null, null);
    assert.equal(anyLive(s), false);
  });
test('an all clear can still be undone when the person has not checked in', () => {
  let s = person();
  s = pass(s, s.next, s.due + 31 * MIN).s;
  const run = s.run,
    now = s.due + 32 * MIN;
  contact(s, run, now, 'safe');
  assert.ok(!contact(s, run, now + 5 * MIN, 'undo').error);
  assert.ok(anyLive(s));
});
test('changing the schedule while paused keeps the pause and its notices', () => {
  const s = person(),
    told = act(s, 'pause', T0, { hours: 24, tell: true }),
    o = act(s, 'settings', T0 + MIN, { time: '08:00', grace: 15 });
  assert.equal(s.phase, 'paused');
  assert.ok(told.messages.length);
  assert.ok(![].concat(o.cancel || []).some(c => c.run === told.messages[0].run));
});

test('a trip plan belongs to every alert while its timer runs, and after the timer runs out during that alert', () => {
  let s = person();
  const { due } = s;
  s = pass(s, s.next, due - 5 * MIN).s;
  act(s, 'startTimer', due - 5 * MIN, { minutes: 60 });
  const ends = s.side.due;
  s = pass(s, due - 5 * MIN, due + 31 * MIN).s;
  assert.ok(anyLive(s));
  assert.deepEqual(planFor(s, s.run), { ends });
  s = pass(s, due + 32 * MIN, due + 100 * MIN).s;
  assert.equal(running(s), false);
  assert.deepEqual(planFor(s, s.run), { ends });
  act(s, 'checkIn', due + 101 * MIN);
  assert.equal(planFor(s, s.run), null);
});
test('a trip plan is not shown once its timer was ended', () => {
  let s = person();
  act(s, 'startTimer', T0, { minutes: 30 });
  act(s, 'endTimer', T0 + MIN);
  s = pass(s, s.next, s.due + 31 * MIN).s;
  assert.ok(anyLive(s));
  assert.equal(planFor(s, s.run), null);
});
test('a trip plan is not shown in a later alert after a contact said the person was safe', () => {
  let s = person();
  act(s, 'startTimer', T0, { minutes: 30 });
  s = pass(s, T0, T0 + 61 * MIN).s;
  contact(s, s.side.run, T0 + 62 * MIN, 'safe');
  s = pass(s, T0 + 63 * MIN, s.due + 31 * MIN).s;
  assert.ok(anyLive(s));
  assert.equal(planFor(s, s.run), null);
});

test('changing the time zone moves the next check-in to the same clock time there', () => {
  const s = person(),
    was = s.due;
  const o = act(s, 'settings', T0, { time: '09:00', grace: 30, tz: 'Australia/Perth' });
  assert.equal(s.due - was, 3 * HOUR);
  assert.equal(clockText(s.due, 'Australia/Perth'), '9:00 am');
  assert.match(o.events.join(), /time zone is now Perth/i);
});
test('changing the time zone leaves a pause and a running timer alone', () => {
  const s = person();
  act(s, 'startTimer', T0, { minutes: 60 });
  act(s, 'pause', T0, { hours: 24 });
  const { pausedUntil } = s,
    { due } = s.side;
  act(s, 'settings', T0, { time: '09:00', grace: 30, tz: 'Australia/Perth' });
  assert.equal(s.pausedUntil, pausedUntil);
  assert.equal(s.side.due, due);
  assert.equal(s.tz, 'Australia/Perth');
});
test('an unknown time zone is refused and changes nothing', () => {
  const s = person(),
    was = structuredClone(s);
  for (const tz of ['Mars/Base', 7, {}])
    assert.match(actions.settings(s, T0, { time: '08:00', grace: 30, tz }).error, /time zone/);
  assert.deepEqual(s, was);
});
