// Quick tests must never hide a real check-in, and a call for help must always get through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIMING, actions as contactActions } from '../src/rules.js';
import { actions, advanceAll, anyLive, blank, nextStep, onRun } from '../src/tracks.js';
const MIN = 60000,
  T0 = Date.parse('2026-12-27T10:00:00Z'); // 9 pm in Sydney
// Starts the way a real account does.
function person(
  contacts = [
    { name: 'Mia', app: true, user: 2 },
    { name: 'Sam', app: true, user: 3 }
  ]
) {
  const s = { ...blank('Alex', 'Australia/Sydney'), contacts };
  assert.ok(!actions.begin(s, T0, { time: '09:00', grace: 30 }).error);
  return s;
}
// Moves time on a minute at a time, saving only when a step is due, as the Worker does.
function pass(s, from, to) {
  const sent = [];
  for (let t = from; t <= to; t += MIN)
    if (nextStep(s) <= t) {
      const o = advanceAll(s, t);
      s = o.state;
      sent.push(...o.messages.map(m => ({ ...m, at: t })));
    }
  return { s, sent, contacts: sent.filter(m => m.to === 'contact') };
}
const act = (s, name, now, extra) => {
  const o = actions[name](s, now, extra || {});
  assert.ok(!o.error, o.error);
  return o;
};
const contact = (s, run, now, i, action) => {
  const o = onRun(s, run, t => contactActions.contact(t, now, { i, action }));
  assert.ok(!o.error, o.error);
  return o;
};

test('a quick test ends by itself after 15 minutes, and the contacts it reached are told', () => {
  let s = person();
  const due = s.due;
  act(s, 'quickTest', T0);
  const r = pass(s, T0, T0 + 60 * MIN);
  assert.equal(anyLive(r.s), false);
  assert.equal(r.s.due, due);
  assert.ok(r.sent.every(m => m.at <= T0 + 15 * MIN));
  assert.deepEqual(
    r.contacts.filter(m => m.at === T0 + 15 * MIN && m.kind === 'testOver').map(m => m.who),
    ['Mia', 'Sam']
  );
});
test('a forgotten quick test does not stop the next real alert', () => {
  let s = person();
  const due = s.due;
  act(s, 'quickTest', due - 60 * MIN);
  const real = pass(s, due - 60 * MIN, due + 31 * MIN).contacts.filter(m => m.at >= due);
  assert.deepEqual(
    real.map(m => [m.kind, m.quick, (m.at - due) / MIN]),
    [['alert', false, 30]]
  );
});
test('a quick test is refused when a real reminder is less than 15 minutes away', () => {
  const s = person(),
    due = s.due;
  assert.match(actions.quickTest(s, due - 24 * MIN).error, /check-in is too close/);
  assert.equal(s.due, due);
  assert.equal(s.quick, false);
});
for (const [how, end] of [
  [
    'checking in',
    (s, t) => {
      act(s, 'checkIn', t);
      return s;
    }
  ],
  ['waiting', (s, t) => pass(s, t, T0 + 20 * MIN).s],
  [
    'a contact saying safe',
    (s, t) => {
      contact(s, s.run, t, 0, 'safe');
      return s;
    }
  ]
]) {
  test(`ending a quick test by ${how} goes back to a pause`, () => {
    let s = person();
    act(s, 'pause', T0, { hours: 72 });
    const until = s.pausedUntil;
    act(s, 'quickTest', T0);
    s = pass(s, T0, T0 + 6 * MIN).s;
    assert.ok(anyLive(s));
    s = end(s, T0 + 7 * MIN);
    assert.equal(s.phase, 'paused');
    assert.equal(s.pausedUntil, until);
    assert.equal(nextStep(s), until);
  });
}
test('a quick test keeps a check-in that was moved', () => {
  const s = person();
  act(s, 'postpone', T0, { minutes: 60 });
  const moved = s.due;
  act(s, 'quickTest', T0);
  act(s, 'checkIn', T0 + 3 * MIN);
  assert.equal(s.due, moved);
});
test('a quick test left running in the old way ends at the next step', () => {
  let s = person();
  act(s, 'quickTest', T0);
  s = pass(s, T0, T0 + 6 * MIN).s;
  delete s.testEnds;
  delete s.held;
  s = pass(s, T0 + 7 * MIN, T0 + 12 * MIN).s;
  assert.equal(anyLive(s), false);
  assert.equal(s.quick, false);
});

test('help during a missed check-in tells everyone already alerted', () => {
  let s = person();
  s = pass(s, s.next, s.due + 36 * MIN).s;
  const now = s.due + 37 * MIN,
    o = act(s, 'sos', now);
  assert.deepEqual(
    o.messages.map(m => [m.kind, m.who, m.quick]),
    [
      ['sos', 'Mia', false],
      ['sos', 'Sam', false]
    ]
  );
  assert.ok(anyLive(s));
  assert.equal(s.sos, true);
});
test('help during a quick test is real, and never ends by itself', () => {
  let s = person();
  act(s, 'quickTest', T0);
  s = pass(s, T0, T0 + 6 * MIN).s;
  assert.ok(anyLive(s));
  const o = act(s, 'sos', T0 + 7 * MIN);
  assert.deepEqual(
    o.messages.map(m => [m.kind, m.quick]),
    [['sos', false]]
  );
  const r = pass(s, T0 + 7 * MIN, T0 + 40 * MIN);
  assert.ok(anyLive(r.s));
  assert.ok(r.contacts.length > 2);
  assert.ok(r.contacts.every(m => !m.quick && m.kind !== 'testOver'));
});
test('help while a contact is handling it tells them, and they keep handling it', () => {
  let s = person();
  s = pass(s, s.next, s.due + 31 * MIN).s;
  contact(s, s.run, s.due + 32 * MIN, 0, 'handle');
  const now = s.due + 33 * MIN,
    o = act(s, 'sos', now);
  assert.deepEqual(
    o.messages.map(m => [m.kind, m.who]),
    [['sos', 'Mia']]
  );
  assert.equal(s.phase, 'handling');
  assert.equal(s.handler, 0);
  assert.equal(s.next, now + TIMING.normal.updateAfter * MIN);
});
test('help asks a contact who could not help before', () => {
  let s = person();
  s = pass(s, s.next, s.due + 31 * MIN).s;
  contact(s, s.run, s.due + 32 * MIN, 0, 'cant');
  act(s, 'sos', s.due + 33 * MIN);
  assert.deepEqual(s.cant, []);
});
test("help during a timer's alert goes to the contacts on that alert", () => {
  let s = person();
  const due = s.due;
  act(s, 'startTimer', T0, { minutes: 30 });
  s = pass(s, T0, T0 + 61 * MIN).s;
  const run = s.side.run;
  const o = act(s, 'sos', T0 + 62 * MIN);
  assert.deepEqual(
    o.messages.map(m => [m.kind, m.who, m.run]),
    [['sos', 'Mia', run]]
  );
  assert.equal(s.side.sos, true);
  assert.equal(s.phase, 'wait');
  assert.equal(s.due, due);
});
test('asking for help twice says contacts know, and sends nothing more', () => {
  const s = person();
  act(s, 'sos', T0);
  const o = actions.sos(s, T0 + MIN);
  assert.match(o.error, /already been told you need help/);
  assert.equal(o.messages, undefined);
});
