// When the next check-in is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goodZone, nextDue } from '../src/rules.js';
import { HOUR, START, ZONE, clock } from './helpers/person.js';

const wall = ms =>
  new Intl.DateTimeFormat('en-AU', {
    timeZone: ZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .format(ms)
    .replace(',', '');
function next(count, time, plan, after = START) {
  const seen = [];
  for (let t = after; seen.length < count;) seen.push(wall((t = nextDue(time, ZONE, t, plan))));
  return seen;
}

test('a daily check-in is at the same time each day', () =>
  assert.deepEqual(next(3, '09:00'), ['Mon 09:00', 'Tue 09:00', 'Wed 09:00']));
test('a time later today comes before tomorrow', () => assert.deepEqual(next(1, '21:01'), ['Sun 21:01']));
test('a check-in at this very moment moves to the next one', () => assert.deepEqual(next(1, '21:00'), ['Mon 21:00']));
test('chosen days skip the others', () =>
  assert.deepEqual(next(4, '09:00', { days: [1, 5] }), ['Mon 09:00', 'Fri 09:00', 'Mon 09:00', 'Fri 09:00']));
test('one day a week works from any day', () =>
  assert.deepEqual(next(2, '09:00', { days: [0] }), ['Sun 09:00', 'Sun 09:00']));
test('every few hours is counted from the chosen time', () =>
  assert.deepEqual(next(3, '09:30', { every: 8 }), ['Mon 01:30', 'Mon 09:30', 'Mon 17:30']));
test('every few hours leaves out quiet hours, from the first minute until the last', () => {
  assert.deepEqual(next(6, '09:00', { every: 4, quiet: ['22:00', '07:00'] }), [
    'Mon 09:00',
    'Mon 13:00',
    'Mon 17:00',
    'Mon 21:00',
    'Tue 09:00',
    'Tue 13:00'
  ]);
  assert.deepEqual(next(3, '09:00', { every: 4, quiet: ['13:00', '17:00'] }), ['Mon 01:00', 'Mon 05:00', 'Mon 09:00']);
  assert.deepEqual(next(2, '09:00', { every: 4, quiet: ['13:00', '17:00'] }, START + 12.5 * HOUR), [
    'Mon 17:00',
    'Mon 21:00'
  ]);
});
test('quiet hours in the middle of the day work too', () =>
  assert.deepEqual(next(3, '06:00', { every: 6, quiet: ['10:00', '14:00'] }), ['Mon 00:00', 'Mon 06:00', 'Mon 18:00']));
test('quiet hours that leave no check-in are refused', () =>
  assert.throws(() => nextDue('09:00', ZONE, START, { every: 12, quiet: ['08:00', '22:00'] })));

test('daylight saving keeps the wall-clock time', () => {
  for (const [before, hours] of [
    ['2026-10-02T00:00:00Z', 23],
    ['2027-04-01T12:00:00Z', 24],
    ['2027-04-02T12:00:00Z', 25]
  ]) {
    const a = nextDue('09:00', ZONE, Date.parse(before)),
      b = nextDue('09:00', ZONE, a);
    assert.deepEqual([clock(a), clock(b), (b - a) / HOUR], ['9:00 am', '9:00 am', hours]);
  }
});
test('a time that daylight saving skips moves an hour later', () =>
  assert.equal(clock(nextDue('02:30', ZONE, Date.parse('2026-10-03T14:00:00Z'))), '3:30 am'));
test('a time that happens twice is used once', () => {
  const first = nextDue('02:30', ZONE, Date.parse('2027-04-03T13:00:00Z'));
  assert.equal(nextDue('02:30', ZONE, first) - first, 25 * HOUR);
});
test('only real time zones are accepted', () => {
  assert.ok(goodZone('Australia/Perth'));
  for (const tz of ['Mars/Base', '', 7, null, {}]) assert.equal(goodZone(tz), false);
});
