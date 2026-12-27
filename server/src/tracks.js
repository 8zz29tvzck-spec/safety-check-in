// A person's usual check-ins and one timer can run side by side. Each is a "track" with the same steps (rules.js).
// The usual check-ins are the state itself. The timer is kept in state.side.
import { TIMER_MINUTES, actions as one, advance, isLive, nextAt } from './rules.js';

const MIN = 60000;
const SHARED = ['name', 'tz', 'contacts', 'time', 'grace', 'every', 'days', 'quiet', 'method'];
const COUNTERS = ['seq', 'runs'];

export const sideOf = s => s.side && { ...Object.fromEntries([...SHARED, ...COUNTERS].map(k => [k, s[k]])), ...s.side };
function keepSide(s, t) {
  COUNTERS.forEach(k => { s[k] = t[k]; });
  s.side = Object.fromEntries(Object.entries(t).filter(([k]) => !SHARED.includes(k) && !COUNTERS.includes(k)));
}
export const running = s => !!s.side && s.side.phase !== 'done';
export const anyLive = s => isLive(s) || (!!s.side && isLive(s.side));
// When the timer is over it is kept until its all clear can no longer be undone.
const tidy = (s, now) => { if (s.side?.phase === 'done' && !(s.side.undo?.until > now)) s.side = null; };
export const nextStep = s => Math.min(nextAt(s), s.side ? nextAt(s.side) : Infinity);

const join = (...outs) => ({ messages: outs.flatMap(o => o.messages || []), events: outs.flatMap(o => o.events || []), cancel: outs.flatMap(o => o.cancel || []) });
function onSide(s, step) {
  const t = sideOf(s), out = step(t);
  if (out && !out.error) keepSide(s, t);
  return out;
}

export function advanceAll(state, now) {
  const first = advance(state, now, !!state.side && isLive(state.side)), s = first.state;
  if (!s.side) return { state: s, ...join(first) };
  const second = advance(sideOf(s), now, isLive(s));
  keepSide(s, second.state); tidy(s, now);
  return { state: s, ...join(first, second) };
}

const settled = s => !anyLive(s) && !s.quick && ['wait', 'paused'].includes(s.phase);
const clean = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export const actions = {
  ...one,
  // One tap answers everything that is waiting for an answer. A timer that is still running carries on.
  checkIn(s, now) {
    const answer = running(s) && !['wait', 'reminded'].includes(s.side.phase), waiting = s.phase === 'wait' && !s.quick;
    const outs = [];
    if (answer) outs.push(onSide(s, t => one.checkIn(t, now)));
    if (!answer || !waiting) outs.push(one.checkIn(s, now));
    s.last = now; tidy(s, now);
    return join(...outs);
  },
  startTimer(s, now, { minutes }) {
    if (running(s)) return { error: 'A timer is already running.' };
    if (s.quick || anyLive(s)) return { error: 'Check in first, then start a timer.' };
    if (!TIMER_MINUTES.includes(+minutes)) return { error: 'Choose how long the timer runs.' };
    const due = now + minutes * MIN;
    s.runs += 1;
    s.side = { timer: true, phase: 'wait', due, base: due, next: due - 10 * MIN, quick: false, sos: false, turn: -1, told: [], opened: [], texts: [], cant: [], alertedAt: 0, alertAt: 0, undo: null, handler: -1, run: s.runs };
    return { events: [`Timer started for ${minutes < 60 ? `${minutes} minutes` : minutes == 60 ? '1 hour' : `${minutes / 60} hours`}`] };
  },
  endTimer(s, now) {
    if (!running(s)) return { error: 'No timer is running.' };
    const out = onSide(s, t => one.checkIn(t, now));
    s.last = now; tidy(s, now);
    return out;
  },
  addTime: (s, now) => running(s) ? onSide(s, t => one.postpone(t, now, { minutes: 30 })) : { error: 'No timer is running.' },
  quickTest: (s, now) => running(s) ? { error: 'End your timer first, then start a quick test.' } : one.quickTest(s, now),
  sos: (s, now) => anyLive(s) ? { error: 'Your contacts have already been alerted.' } : one.sos(s, now),
  pause: (s, now, b) => anyLive(s) ? { error: 'An alert is active. Check in first.' } : one.pause(s, now, b),
  // Pretend contacts. Real ones will need to accept an invitation first.
  contacts(s, now, { list }) {
    if (!settled(s) || (running(s) && !['wait'].includes(s.side.phase))) return { error: 'Check in first, then change your contacts.' };
    const next = Array.isArray(list) ? list.slice(0, 4).map(c => ({ name: clean(c?.name, 20), app: !!c?.app })) : [];
    if (!next.length || next.length > 3) return { error: 'Choose one to three contacts.' };
    if (next.some(c => !c.name)) return { error: 'Give each contact a name.' };
    if (new Set(next.map(c => c.name.toLowerCase())).size !== next.length) return { error: 'Give each contact a different name.' };
    s.contacts = next; s.undo = null; if (s.side) { s.side.undo = null; tidy(s, now); }
    return { events: ['Contacts changed'] };
  },
  method(s, now, { method }) {
    if (!['tap', 'pin'].includes(method)) return { error: 'Choose how you check in.' };
    s.method = method;
    return { events: [method === 'pin' ? 'Check-ins now need your PIN' : 'Check-ins now take one tap'] };
  }
};

// Finds which track a contact's link belongs to.
const owns = (t, run) => !!t && (t.run === run || t.undo?.state.run === run);
export function onRun(s, run, step) {
  if (owns(s, run)) return step(s);
  if (!owns(s.side, run)) return null;
  return onSide(s, step);
}
export const trackOf = (s, run) => owns(s, run) ? s : owns(s.side, run) ? sideOf(s) : null;
