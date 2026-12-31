// Makes up hundreds of histories, then lets the person go quiet. Whatever came before, somebody must get a real alert.
// To repeat a failure or try more: WALK_SEED=7 WALK_COUNT=5000 node --test test/random-walk.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { UPDATES } from '../src/rules.js';
import { nextStep } from '../src/tracks.js';
import { DAY, HOUR, MIN, Person, REQUESTS } from './helpers/person.js';

const SEED = +process.env.WALK_SEED || 1,
  COUNT = +process.env.WALK_COUNT || 400;
const ZONES = [
  'Australia/Sydney',
  'Australia/Perth',
  'Australia/Lord_Howe',
  'Europe/London',
  'America/New_York',
  'Pacific/Auckland'
];
const TO_CONTACTS = ['alert', 'sos', 'again', 'update'];

function dice(seed) {
  const roll = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { roll, pick: list => list[Math.floor(roll() * list.length)] };
}
function born({ roll, pick }) {
  const plan = pick([
    {},
    {},
    { days: [1, 2, 3, 4, 5] },
    { every: pick([4, 6, 8, 12]) },
    { every: 4, quiet: ['22:00', '07:00'] }
  ]);
  return new Person({
    // Months when clocks change in one of the zones, among others.
    at: Date.UTC(2027, pick([2, 3, 8, 9, 10, 11]), 1 + roll() * 28, roll() * 24, roll() * 60),
    tz: pick(ZONES),
    time: `${String(Math.floor(roll() * 24)).padStart(2, '0')}:${pick(['00', '15', '30'])}`,
    grace: pick([15, 30, 60]),
    ...plan,
    contacts: pick([['Mia'], ['Mia', 'Sam'], ['Mia', { name: 'Kim', app: true }, { name: 'Jordan' }]])
  });
}
const lastMove = p => p.moves.slice(-12).join(' > ');

// These hold after every step.
function check(p) {
  const why = lastMove(p),
    on = p.s.phase !== 'off';
  assert.ok(!on || nextStep(p.s) < Infinity, `nothing would ever happen again: ${why}`);
  assert.equal(new Set(p.sent.map(m => m.id)).size, p.sent.length, `two messages share a number: ${why}`);
  for (const m of p.sent.slice(p.checked)) {
    assert.ok(m.title && m.body && !/undefined|NaN|null/.test(m.title + m.body), `"${m.title}. ${m.body}": ${why}`);
    if (m.kind !== 'alert' || m.quick) continue;
    // Nobody is alerted until the person has had a warning and at least three minutes to answer it.
    // It is five, less the two minutes that a slow server is allowed.
    const warned = p.sent.find(x => x.run === m.run && x.kind === 'last');
    assert.ok(warned && m.at - warned.at >= 3 * MIN, `alerted without a warning: ${why}`);
  }
  p.checked = p.sent.length;
}
function move(p, { roll, pick }) {
  const wait = Math.ceil(pick([1, 4, 9, 20, 45, 120, 600, 1500]) * roll());
  p.moves.push(`wait ${wait}`);
  for (let i = 0; i < wait; i++) {
    p.pass(1);
    assert.ok(nextStep(p.s) > p.now, `a step was left undone: ${lastMove(p)}`);
    if (p.checked !== p.sent.length) check(p);
  }
  if (roll() < 0.05) {
    p.moves.push('outage');
    p.outage(pick([3, 30, 400]));
  } else if (p.alerting && roll() < 0.4) {
    const who = pick(p.s.contacts).name,
      action = pick(['handle', 'cant', 'safe', 'undo', 'news', 'opens', 'leaves']);
    p.moves.push(`${who} ${action}`);
    if (action === 'opens') p.opens(who);
    else if (action === 'leaves') p.s.contacts.length > 1 && p.between('leave', who);
    else p.tryAs(who, action, { news: pick(UPDATES) });
  } else {
    const action = pick([
      ...Object.keys(REQUESTS).filter(x => x !== 'contacts'),
      'checkIn',
      'checkIn',
      'quickTest',
      'startTimer',
      'undo',
      'leave',
      'ask'
    ]);
    p.moves.push(action);
    const who = pick(p.s.contacts).name;
    if (action === 'undo') p.tryAs(who, 'undo');
    else if (action === 'ask' || (action === 'leave' && p.s.contacts.length > 1)) p.between(action, who);
    else if (action !== 'leave')
      p.try(action, {
        ...REQUESTS[action],
        minutes: pick([30, 60, 120]),
        hours: pick([1, 24, 72]),
        method: 'tap',
        on: true,
        all: pick([true, false]),
        ...(action === 'settings' ? { time: pick(['07:00', '21:30']), grace: pick([15, 60]) } : {})
      });
  }
  check(p);
}
// The longest anyone could wait: a pause, then the next check-in, then the time to answer it.
function goQuiet(p) {
  const start = p.now,
    from = p.sent.length,
    gap = p.s.days ? 4 * DAY : DAY;
  p.moves.push('goes quiet');
  const limit = Math.max(p.s.pausedUntil || 0, p.s.held?.pausedUntil || 0, start) + gap + 3 * HOUR;
  p.until(limit + 6 * HOUR);
  check(p);
  const real = p.sent.slice(from).filter(m => m.to !== 'Alex' && !m.quick && TO_CONTACTS.includes(m.kind));
  assert.ok(real.length, `no real alert was ever sent: ${lastMove(p)}`);
  assert.ok(real[0].at <= limit, `the first alert came late: ${lastMove(p)}`);
  real
    .slice(1)
    .forEach((m, i) => assert.ok(m.at - real[i].at <= 61 * MIN, `alerts stopped for a while: ${lastMove(p)}`));
  assert.ok(p.now - real.at(-1).at <= 61 * MIN, `alerts stopped: ${lastMove(p)}`);
}

test(`${COUNT} made-up histories, and somebody is always alerted in the end`, () => {
  let quiet = 0;
  for (let n = 0; n < COUNT; n++) {
    const d = dice(SEED * 1e6 + n),
      p = born(d);
    p.moves = [`history ${n}`];
    p.checked = 0;
    for (let i = 0, moves = 5 + d.roll() * 15; i < moves; i++) move(p, d);
    if (p.s.phase === 'off') continue;
    goQuiet(p);
    quiet++;
  }
  assert.ok(quiet > COUNT / 2);
});
