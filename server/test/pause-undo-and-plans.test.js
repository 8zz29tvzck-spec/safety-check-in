// A pause, an all clear and a change of settings must each do only what they say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFor } from '../src/tracks.js';
import { DAY, HOUR, MIN, Person, brief, clock } from './helpers/person.js';

const paused = (hours, options) => {
  const p = new Person(options);
  p.act('pause', { hours });
  p.ends = p.now + hours * HOUR;
  return p;
};
const missed = () => {
  const p = new Person();
  p.was = p.due;
  return p.until(p.due + 31 * MIN);
};
// Nothing at all is sent until the pause ends, and then check-ins carry on.
function staysPaused(p, until = p.ends) {
  const { length } = p.sent;
  p.until(until - MIN);
  assert.equal(p.sent.length, length);
  p.until(until + DAY);
  assert.ok(p.sent.length > length);
}

test('pausing sends nothing, then check-ins resume by themselves', () => staysPaused(paused(48)));
test('a pause lasts between an hour and a week', () => {
  for (const [asked, hours] of [
    [0.2, 1],
    [200, 168],
    ['x', 24]
  ]) {
    const p = new Person(),
      { now } = p;
    p.act('pause', { hours: asked });
    p.ends = now + hours * HOUR;
    staysPaused(p);
  }
});
test('contacts are told about a pause only if the person asks for that', () => {
  assert.deepEqual(new Person().act('pause', { hours: 24 }), []);
  const sent = new Person().act('pause', { hours: 24, tell: true });
  assert.deepEqual(brief(sent), ['Mia paused', 'Sam paused']);
  assert.match(sent[0].body, /until Monday,? (at )?9:00 pm/);
});
test('answering a timer keeps a pause', () => {
  const p = paused(72);
  p.act('startTimer', { minutes: 30 });
  p.pass(31);
  p.act('checkIn');
  assert.equal(p.timer, null);
  staysPaused(p);
});
test('checking in with only a pause to answer still ends the pause', () => {
  const p = paused(72);
  p.act('checkIn');
  p.refused('resume');
  assert.equal(clock(p.due), '9:00 am');
});
test('changing the schedule while paused keeps the pause and its notices', () => {
  const p = new Person();
  p.act('pause', { hours: 24, tell: true });
  p.ends = p.now + DAY;
  p.act('settings', { time: '08:00', grace: 15 });
  assert.ok(p.sent.every(m => !m.stopped));
  staysPaused(p);
});

test('a contact cannot restart an alert after the person has checked in', () => {
  const p = missed(),
    link = p.linkOf('Mia');
  p.says('Mia', 'safe');
  p.act('checkIn');
  p.pass(5);
  p.cannot('Mia', 'undo', { link });
  assert.equal(p.alerting, false);
});
test("a contact cannot restart a timer's alert after the person has checked in", () => {
  const p = new Person();
  p.act('startTimer', { minutes: 30 });
  p.pass(61);
  const link = p.linkOf('Mia');
  p.says('Mia', 'safe');
  p.act('checkIn');
  p.cannot('Mia', 'undo', { link });
  assert.equal(p.alerting, false);
});
test('an all clear can still be undone when the person has not checked in', () => {
  const p = missed();
  p.says('Mia', 'safe');
  p.pass(5);
  p.says('Mia', 'undo');
  assert.ok(p.alerting);
});

const plan = (p, link) => planFor(p.s, link ?? p.linkOf('Mia'));
test('a trip plan belongs to every alert while its timer runs, and after the timer runs out during that alert', () => {
  const p = new Person(),
    { due } = p;
  p.until(due - 5 * MIN);
  p.act('startTimer', { minutes: 60 });
  const ends = p.timer.due;
  p.until(due + 31 * MIN);
  assert.deepEqual(plan(p), { ends });
  p.until(due + 100 * MIN);
  assert.equal(p.timer, null);
  assert.deepEqual(plan(p), { ends });
  p.act('checkIn');
  assert.equal(plan(p, p.s.run), null);
});
test('a trip plan is not shown once its timer was ended', () => {
  const p = new Person();
  p.act('startTimer', { minutes: 30 });
  p.act('endTimer');
  p.until(p.due + 31 * MIN);
  assert.ok(p.alerting);
  assert.equal(plan(p), null);
});
test('a trip plan is not shown in a later alert after a contact said the person was safe', () => {
  const p = new Person(),
    { due } = p;
  p.act('startTimer', { minutes: 30 });
  p.pass(61);
  p.says('Mia', 'safe');
  p.until(due + 31 * MIN);
  assert.ok(p.alerting);
  assert.equal(plan(p), null);
});

test('changing the time zone moves the next check-in to the same clock time there', () => {
  const p = new Person(),
    { due } = p;
  p.act('settings', { time: '09:00', grace: 30, tz: 'Australia/Perth' });
  assert.equal(p.due - due, 3 * HOUR);
  assert.equal(clock(p.due, 'Australia/Perth'), '9:00 am');
  assert.match(p.history.at(-1), /time zone is now Perth/i);
});
test('changing the time zone leaves a pause and a running timer alone', () => {
  const p = paused(24);
  p.act('startTimer', { minutes: 60 });
  const { due } = p.timer;
  p.act('settings', { time: '09:00', grace: 30, tz: 'Australia/Perth' });
  assert.equal(p.timer.due, due);
  p.act('endTimer');
  staysPaused(p);
});
test('settings that make no sense are refused', () => {
  const good = { time: '08:00', grace: 30 };
  for (const [bad, why] of [
    [{ time: '24:00' }, /Choose a time/],
    [{ time: '8am' }, /Choose a time/],
    [{ time: undefined }, /Choose a time/],
    [{ grace: 20 }, /Choose a time/],
    [{ every: 5 }, /how often/],
    [{ days: [] }, /at least one day/],
    [{ days: [7] }, /at least one day/],
    [{ days: [-1] }, /at least one day/],
    [{ days: [1.5] }, /at least one day/],
    [{ every: 4, quiet: ['22:00'] }, /quiet hours start and end/],
    [{ every: 4, quiet: ['22:00', '25:00'] }, /quiet hours start and end/],
    [{ every: 4, quiet: ['00:00', '23:59'] }, /cover every check-in/],
    [{ tz: 'Mars/Base' }, /time zone/],
    [{ tz: 7 }, /time zone/],
    [{ tz: {} }, /time zone/]
  ])
    assert.match(new Person().refused('settings', { ...good, ...bad }), why, JSON.stringify(bad));
});
test('chosen days and hours are kept, and every day means no days are chosen', () => {
  const next = extra => {
    const p = new Person({ at: Date.parse('2027-01-01T10:00:00Z') });
    p.act('settings', { time: '09:00', grace: 30, ...extra });
    return new Date(p.due).toISOString().slice(0, 13);
  };
  assert.equal(next({}), '2027-01-01T22'); // Saturday 9 am in Sydney
  assert.equal(next({ days: [1, '2', 1] }), '2027-01-03T22');
  assert.equal(next({ days: [0, 1, 2, 3, 4, 5, 6] }), '2027-01-01T22');
  assert.equal(next({ every: 4, days: [1] }), '2027-01-01T14');
  assert.equal(next({ every: 4, quiet: ['22:00', '08:00'] }), '2027-01-01T22');
});
