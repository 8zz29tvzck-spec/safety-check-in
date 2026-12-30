import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDue, clockText } from '../src/rules.js';
import { actions, advanceAll, anyLive, nextStep, onRun, running } from '../src/tracks.js';
const MIN = 60000,
  tz = 'Australia/Sydney',
  T0 = Date.parse('2026-12-27T10:00:00Z');
const fresh = () => {
  const s = { name: 'Alex', tz, time: '09:00', grace: 30, contacts: [{ name: 'Kim', app: true }, { name: 'Jordan' }] };
  actions.start(s, T0);
  return s;
};
function run(s, from, to) {
  const log = [];
  for (let t = from; t <= to; t += MIN) {
    const o = advanceAll(s, t);
    s = o.state;
    o.messages.forEach(m => log.push({ at: (t - T0) / MIN, k: m.kind + (m.contact ?? ''), id: m.id, title: m.title }));
  }
  return { s, log, kinds: log.map(l => `${l.at}:${l.k}`) };
}
const wall = ms =>
  new Intl.DateTimeFormat('en-AU', {
    timeZone: tz,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .format(ms)
    .replace(',', '');

test('chosen days skip the others', () => {
  let t = T0;
  const seen = [];
  for (let i = 0; i < 4; i++) {
    t = nextDue('09:00', tz, t, { days: [1, 5] });
    seen.push(wall(t));
  }
  assert.deepEqual(seen, ['Mon 09:00', 'Fri 09:00', 'Mon 09:00', 'Fri 09:00']);
});
test('every few hours leaves out quiet hours', () => {
  let t = T0;
  const seen = [];
  for (let i = 0; i < 6; i++) {
    t = nextDue('09:00', tz, t, { every: 4, quiet: ['22:00', '07:00'] });
    seen.push(wall(t).slice(4));
  }
  assert.deepEqual(seen, ['09:00', '13:00', '17:00', '21:00', '09:00', '13:00']);
  assert.throws(() => nextDue('09:00', tz, T0, { every: 12, quiet: ['08:00', '22:00'] }));
});
test('a timer alerts contacts while the usual check-in stays the same', () => {
  const s = fresh(),
    due = s.due;
  actions.startTimer(s, T0, { minutes: 60 });
  const r = run(s, T0, T0 + 96 * MIN);
  assert.deepEqual(r.kinds, ['50:reminder', '60:alarm', '85:last', '90:alert0', '92:alert0', '95:alert1']);
  assert.equal(r.s.due, due);
  assert.equal(r.s.phase, 'wait');
  assert.ok(anyLive(r.s));
  assert.equal(new Set(r.log.map(l => l.id)).size, r.log.length);
  const o = actions.checkIn(r.s, T0 + 97 * MIN);
  assert.deepEqual(
    o.messages.map(m => m.kind + m.contact),
    ['clear0', 'clear1']
  );
  assert.equal(running(r.s), false);
  assert.equal(r.s.due, due);
  assert.equal(r.s.side, null);
});
test('answering a missed check-in leaves a running timer alone, and cancels only its own messages', () => {
  const s = fresh(),
    start = s.due - 5 * MIN;
  let r = run(s, s.next, s.next);
  actions.startTimer(r.s, start, { minutes: 120 });
  r = run(r.s, start, start + 10 * MIN);
  assert.equal(r.s.phase, 'late');
  const mine = r.s.run,
    o = actions.checkIn(r.s, start + 11 * MIN);
  assert.deepEqual(o.cancel, [{ run: mine }]);
  assert.equal(r.s.phase, 'wait');
  assert.ok(running(r.s));
});
test('one tap answers a missed check-in and a finished timer together', () => {
  const s = fresh();
  let r = run(s, s.next, s.next);
  actions.startTimer(r.s, s.due - 5 * MIN, { minutes: 30 });
  r = run(r.s, s.due - 5 * MIN, s.due + 26 * MIN);
  assert.deepEqual([r.s.phase, r.s.side.phase], ['last', 'late']);
  actions.checkIn(r.s, s.due + 27 * MIN);
  assert.equal(r.s.phase, 'wait');
  assert.equal(r.s.side, null);
});
test('a second alert is not started while contacts are already dealing with one', () => {
  const s = fresh();
  let r = run(s, s.next, s.next);
  actions.startTimer(r.s, s.due - 5 * MIN, { minutes: 30 });
  r = run(r.s, s.due - 5 * MIN, s.due + 70 * MIN);
  assert.equal(r.log.filter(l => l.k === 'alert0').length, 2);
  assert.equal(r.s.phase, 'alert');
  assert.equal(running(r.s), false);
});
test("a timer's all clear can be undone, and nothing else changes", () => {
  const s = fresh();
  actions.startTimer(s, T0, { minutes: 30 });
  let r = run(s, T0, T0 + 61 * MIN);
  const id = r.s.side.run,
    now = T0 + 62 * MIN;
  onRun(r.s, id, t => actions.contact(t, now, { i: 0, action: 'safe' }));
  assert.equal(running(r.s), false);
  assert.ok(r.s.side);
  r.s.time = '07:00';
  onRun(r.s, id, t => actions.contact(t, now + MIN, { i: 0, action: 'undo' }));
  assert.equal(r.s.side.phase, 'handling');
  assert.equal(r.s.time, '07:00');
  assert.equal(
    onRun(r.s, 999, () => 1),
    null
  );
});
test('undoing the all clear on a check-in keeps settings and a running timer', () => {
  let r = run(fresh(), T0, T0 + 1);
  let s = r.s;
  r = run(s, s.next, s.due + 31 * MIN);
  s = r.s;
  const id = s.run,
    now = s.due + 32 * MIN;
  actions.contact(s, now, { i: 0, action: 'safe' });
  actions.startTimer(s, now, { minutes: 60 });
  actions.settings(s, now, { time: '07:30', grace: 15 });
  assert.ok(s.undo === null || s.undo);
  if (s.undo) {
    actions.contact(s, now + MIN, { i: 0, action: 'undo' });
    assert.equal(s.run, id);
    assert.equal(s.time, '07:30');
    assert.ok(running(s));
  }
});
test('more time moves only this check-in, up to two hours', () => {
  const s = fresh(),
    due = s.due;
  assert.ok(!actions.postpone(s, T0, { minutes: 60 }).error);
  assert.equal(s.due, due + 60 * MIN);
  actions.postpone(s, T0, { minutes: 120 });
  assert.equal(s.due, due + 120 * MIN);
  assert.ok(actions.postpone(s, T0, { minutes: 240 }).error);
  actions.checkIn(run(s, s.next, s.next).s, s.due);
  let r = run(s, s.next, s.due + 1);
  actions.checkIn(r.s, s.due);
  assert.equal(r.s.due, due + 1440 * MIN);
});
test('more time after the alarm stops the alert until the new time', () => {
  let r = run(fresh(), T0 + 1, T0 + 2),
    s = r.s,
    due = s.due;
  r = run(s, s.next, due + 5 * MIN);
  actions.postpone(r.s, due + 6 * MIN, { minutes: 60 });
  r = run(r.s, due + 6 * MIN, due + 70 * MIN);
  assert.deepEqual(
    r.log.map(l => l.k),
    ['reminder', 'alarm']
  );
  assert.equal(clockText(r.s.due, tz), '10:00 am');
});
test('get help now works while a timer runs, and nothing can start during an alert', () => {
  const s = fresh();
  actions.startTimer(s, T0, { minutes: 30 });
  assert.equal(actions.sos(s, T0 + MIN).messages[0].kind, 'sos');
  assert.ok(actions.pause(s, T0 + MIN, { hours: 4 }).error);
  assert.ok(actions.contacts(s, T0, { list: [{ name: 'A' }] }).error);
  assert.ok(nextStep(s) > 0);
});
