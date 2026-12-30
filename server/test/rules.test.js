import test from 'node:test';
import assert from 'node:assert/strict';
import { actions, advance, nextAt, nextDue, clockText, open } from '../src/rules.js';
const MIN = 60000, tz = 'Australia/Sydney', T0 = Date.parse('2026-12-27T10:00:00Z');
const fresh = (over = {}) => { const s = { name: 'Alex', tz, time: '09:00', grace: 30, contacts: [{ name: 'Kim', app: true }, { name: 'Jordan' }], ...over }; actions.start(s, T0); return s; };
// Runs the clock a minute at a time and records what was sent, in minutes after the check-in was due.
function run(s, minutes, from = s.next, due = s.due) {
  const log = [];
  for (let t = from; t <= from + minutes * MIN; t += MIN) { const o = advance(s, t); s = o.state; o.messages.forEach(m => log.push([(t - due) / MIN, m.kind + (m.to === 'contact' ? m.contact + (m.by === 'text' ? 't' : '') : ''), m.id])); }
  return { s, log, kinds: log.map(l => `${l[0]}:${l[1]}`) };
}
test('a missed check-in warns the user, then alerts each contact in turn', () => {
  const s = fresh(), { kinds, log } = run(s, 60);
  assert.equal(clockText(s.due, tz), '9:00 am');
  assert.deepEqual(kinds.slice(0, 7), ['-10:reminder', '0:alarm', '25:last', '30:alert0', '32:alert0t', '35:alert1t', '40:again0t']);
  assert.equal(new Set(log.map(l => l[2])).size, log.length);
});
test('repeats slow to hourly after two hours, and never stop', () => {
  const at = run(fresh(), 1500).log.map(l => l[0]).filter(m => m >= 30), late = at.filter(m => m > 150);
  assert.ok(late.length >= 20); late.slice(1).forEach((m, i) => assert.equal(m - late[i], 60));
});
test('checking in on time sends nothing and moves to the next day', () => {
  const s = fresh(), due = s.due; let o = advance(s, s.next); const n = o.state;
  const r = actions.checkIn(n, due - 5 * MIN); assert.deepEqual(r.messages, []); assert.equal(n.due, due + 1440 * MIN);
  assert.deepEqual(advance(n, due + 60 * MIN).messages, []);
});
test('an early check-in does not cancel the one that is due', () => { const s = fresh(), due = s.due; actions.checkIn(s, due - 300 * MIN); assert.equal(s.due, due); });
test('checking in during an alert tells only the contacts who were alerted', () => {
  const { s } = run(fresh(), 42); const r = actions.checkIn(s, s.due + 33 * MIN);
  assert.deepEqual(r.messages.map(m => m.kind + m.contact), ['clear0']); assert.deepEqual(r.cancel, { run: 1 }); assert.equal(s.phase, 'wait');
});
test('after an outage the user still gets a warning before contacts', () => {
  const s = fresh(), due = s.due, { kinds } = run(s, 30, due + 300 * MIN, due);
  assert.deepEqual(kinds.slice(0, 4), ['300:alarm', '305:last', '310:alert0', '312:alert0t']);
});
test('an outage part way through still leaves time to answer', () => {
  const a = run(fresh(), 11), due = a.s.due, b = run(a.s, 20, due + 90 * MIN, due);
  assert.deepEqual(b.kinds.slice(0, 2), ['90:last', '95:alert0']);
});
test('running the same minute twice gives the same message number', () => { const s = fresh(); assert.equal(advance(s, s.next).messages[0].id, advance(s, s.next).messages[0].id); });
test('a handling contact is asked for news, then the next contact is alerted', () => {
  let { s } = run(fresh(), 41); const due = s.due, now = due + 32 * MIN, r = actions.contact(s, now, { i: 0, action: 'handle' });
  assert.deepEqual(r.messages.map(m => m.to + m.kind), ['userhandling']); const k = run(s, 60, now, due).kinds;
  assert.deepEqual(k.slice(0, 2), ['62:update0', '64:update0t']);
});
test('two contacts cannot both handle it, and the other is told', () => {
  let { s } = run(fresh(), 46); const now = s.due + 36 * MIN;
  assert.deepEqual(actions.contact(s, now, { i: 1, action: 'handle' }).messages.map(m => m.kind + (m.contact ?? 'user')), ['handling0', 'handlinguser']);
  assert.match(actions.contact(s, now, { i: 0, action: 'handle' }).error, /already handling/);
});
test('a contact who can\'t help passes it on, and nobody is left out for good', () => {
  let { s } = run(fresh(), 40); const due = s.due, now = due + 31 * MIN;
  assert.deepEqual(actions.contact(s, now, { i: 0, action: 'cant' }).messages.map(m => m.kind + m.contact), ['alert1']);
  const only = run(structuredClone(s), 30, now, due).kinds; assert.ok(only.length && only.every(k => k.endsWith('1t')));
  assert.equal(actions.contact(s, now, { i: 1, action: 'cant' }).messages.length, 0);
  assert.ok(run(s, 20, now, due).kinds.length >= 2);
});
test('"safe" ends the alert and can be undone for 30 minutes', () => {
  let { s } = run(fresh(), 46); const oldRun = s.run, seq = s.seq, now = s.due + 36 * MIN;
  const r = actions.contact(s, now, { i: 0, action: 'safe' }); assert.deepEqual(r.messages.map(m => m.kind + (m.contact ?? 'user')), ['clearBy1', 'clearByuser']); assert.equal(s.phase, 'wait');
  const late = structuredClone(s); assert.match(actions.contact(late, now + 31 * MIN, { i: 0, action: 'undo' }).error, /no longer/);
  assert.match(actions.contact(structuredClone(s), now, { i: 1, action: 'undo' }).error, /no longer/);
  const u = actions.contact(s, now + MIN, { i: 0, action: 'undo' }); assert.equal(s.phase, 'handling'); assert.equal(s.run, oldRun); assert.ok(u.messages.every(m => m.id > seq + 1)); assert.equal(u.messages[0].kind, 'reopened');
  assert.ok(run(s, 60, now + MIN).kinds.some(k => k.includes('alert') || k.includes('again')));
});
test('a contact who was never alerted cannot act', () => { let { s } = run(fresh(), 40); assert.match(actions.contact(s, s.due + 31 * MIN, { i: 1, action: 'safe' }).error, /ended/); });
test('the quick test runs every step in about seven minutes', () => {
  const s = fresh(); actions.quickTest(s, T0); const { kinds } = run(s, 10, T0, s.due);
  assert.deepEqual(kinds.slice(0, 6), ['-1:reminder', '0:alarm', '2:last', '3:alert0', '4:alert0t', '5:alert1t']);
});
test('a quick test cannot replace a real missed check-in', () => { const { s } = run(fresh(), 15); assert.match(actions.quickTest(s, s.due + 5 * MIN).error, /Check in first/); });
test('get help now alerts the first contact at once', () => { const s = fresh(), r = actions.sos(s, T0); assert.equal(r.messages[0].kind, 'sos'); assert.equal(r.messages[0].run, s.run); assert.equal(run(s, 6, T0, T0).kinds[0], '2:sos0t'); });
test('pausing sends nothing, then check-ins resume', () => {
  const s = fresh(); actions.pause(s, T0, { hours: 48 }); const until = s.pausedUntil;
  assert.deepEqual(advance(s, until - MIN).messages, []); const n = advance(s, until).state; assert.equal(n.phase, 'wait'); assert.ok(n.due > until);
});
test('daylight saving keeps the wall-clock time', () => {
  for (const [a, h] of [['2026-10-02T00:00:00Z', 23], ['2027-04-03T12:00:00Z', null]]) { const x = nextDue('09:00', tz, Date.parse(a)); assert.equal(clockText(x, tz), '9:00 am'); const y = nextDue('09:00', tz, x); assert.equal(clockText(y, tz), '9:00 am'); if (h) assert.equal((y - x) / 36e5, h); }
  assert.equal(clockText(nextDue('02:30', tz, Date.parse('2026-10-03T14:00:00Z')), tz), '3:30 am');
  assert.equal(nextDue('02:30', tz, nextDue('02:30', tz, Date.parse('2027-04-03T13:00:00Z'))) - nextDue('02:30', tz, Date.parse('2027-04-03T13:00:00Z')), 25 * 36e5);
});
test('opening the app notification saves the text', () => {
  const { s } = run(fresh(), 40); open(s, 0); const k = run(s, 9, s.due + 31 * MIN, s.due).kinds;
  assert.deepEqual(k.slice(0, 2), ['35:alert1t', '40:again0']);
});
test('a contact without the app gets a text straight away', () => {
  const s = fresh({ contacts: [{ name: 'Jordan' }] }); actions.sos(s, T0); assert.equal(s.texts.length, 0);
  const r = actions.sos(fresh({ contacts: [{ name: 'Jordan' }] }), T0); assert.equal(r.messages[0].by, 'text');
});
test('an all clear goes by app only to someone who opened the alert', () => {
  const { s } = run(fresh(), 46); assert.deepEqual(actions.checkIn(structuredClone(s), s.due + 36 * MIN).messages.map(m => m.by), ['text', 'text']);
  open(s, 0); assert.deepEqual(actions.checkIn(s, s.due + 36 * MIN).messages.map(m => m.by), ['app', 'text']);
});
test('no text follows once someone is handling it or the user is safe', () => {
  const { s } = run(fresh(), 40); const h = structuredClone(s); actions.contact(h, s.due + 31 * MIN, { i: 0, action: 'handle' }); assert.equal(h.texts.length, 0);
  actions.checkIn(s, s.due + 31 * MIN); assert.equal(s.texts.length, 0); assert.equal(nextAt(s), s.next);
});
test('texts leave room for a link in one part', () => {
  const { s } = run(fresh({ name: 'Maximiliana', contacts: [{ name: 'Christopher' }, { name: 'Jo' }] }), 1); const seen = [];
  let st = s; for (let t = s.due; t < s.due + 90 * MIN; t += MIN) { const o = advance(st, t); st = o.state; seen.push(...o.messages.filter(m => m.to === 'contact')); }
  assert.ok(seen.length); for (const m of seen) assert.ok(`${m.title}. ${m.body}`.length <= 120, m.title);
});
test('a quick test nobody answers ends by itself, and the real check-in comes back', () => {
  let s = fresh(); const due = s.due; actions.quickTest(s, due - 300 * MIN);
  const all = []; for (let t = due - 300 * MIN; t <= due + 60 * MIN; t += MIN) { const r = advance(s, t); s = r.state; all.push(...r.messages.map(m => ({ ...m, at: t }))); }
  assert.ok(all.some(m => m.quick && m.kind === 'alert')); assert.equal(all.filter(m => m.kind === 'testOver' && m.to === 'user').length, 1);
  assert.ok(all.filter(m => m.quick).every(m => m.at <= due - 280 * MIN)); assert.equal(all.find(m => m.kind === 'alert' && !m.quick).at, due + 30 * MIN);
});
test('a check-in that falls due during an unanswered quick test is not skipped', () => {
  for (const contactEnds of [false, true]) {
    let s = fresh(), done = false; const due = s.due; actions.quickTest(s, due - 3 * MIN);
    const all = []; for (let t = due - 3 * MIN; t <= due + 90 * MIN; t += MIN) {
      const r = advance(s, t); s = r.state; all.push(...r.messages.map(m => ({ ...m, at: t })));
      if (contactEnds && !done && s.told.length) { done = true; assert.ok(!actions.contact(s, t, { i: s.told[0], action: 'safe' }).error); }
    }
    const real = all.find(m => m.kind === 'alert' && !m.quick); assert.ok(real, 'a real alert is sent'); assert.ok(all.some(m => m.kind === 'alarm' && !m.quick && m.at < real.at), 'after a real warning');
  }
});
