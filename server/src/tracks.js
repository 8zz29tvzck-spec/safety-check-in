// A person's usual check-ins and one timer can run side by side. Each is a "track" with the same steps (rules.js).
// The usual check-ins are the state itself. The timer is kept in state.side.
import { TIMER_MINUTES, actions as one, advance, isLive, letter, nextAt } from './rules.js';

const MIN = 60000;
const SHARED = ['name', 'tz', 'contacts', 'time', 'grace', 'every', 'days', 'quiet', 'method'];
const COUNTERS = ['seq', 'runs'];

export const sideOf = s => s.side && { ...Object.fromEntries([...SHARED, ...COUNTERS].map(k => [k, s[k]])), ...s.side };
function keepSide(s, t) {
  COUNTERS.forEach(k => {
    s[k] = t[k];
  });
  s.side = Object.fromEntries(Object.entries(t).filter(([k]) => !SHARED.includes(k) && !COUNTERS.includes(k)));
}
export const running = s => !!s.side && s.side.phase !== 'done';
export const anyLive = s => isLive(s) || (!!s.side && isLive(s.side));
// When the timer is over it is kept until its all clear can no longer be undone.
const tidy = (s, now) => {
  if (s.side?.phase === 'done' && !(s.side.undo?.until > now)) s.side = null;
};
export const nextStep = s => Math.min(nextAt(s), s.side ? nextAt(s.side) : Infinity);

const join = (...outs) => ({
  messages: outs.flatMap(o => o.messages || []),
  events: outs.flatMap(o => o.events || []),
  cancel: outs.flatMap(o => o.cancel || [])
});
function onSide(s, step) {
  const t = sideOf(s),
    out = step(t);
  if (out && !out.error) keepSide(s, t);
  return out;
}

export function advanceAll(state, now) {
  const first = advance(state, now, !!state.side && isLive(state.side)),
    s = first.state;
  if (!s.side) return { state: s, ...join(first) };
  const ran = running(s),
    second = advance(sideOf(s), now, isLive(s));
  keepSide(s, second.state);
  // The timer ran out while contacts were already busy. They still need to know about the trip.
  if (ran && !running(s) && isLive(s)) s.lateTimer = { run: s.run, ends: s.side.due };
  tidy(s, now);
  return { state: s, ...join(first, second) };
}

const clean = (v, max) =>
  String(v || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);

export const MOST_CONTACTS = 5;
// A new person has no check-ins until they choose a time.
export const blank = (name, tz) => ({
  name,
  tz,
  contacts: [],
  time: '09:00',
  grace: 30,
  method: 'tap',
  phase: 'off',
  due: 0,
  base: 0,
  next: 0,
  quick: false,
  sos: false,
  turn: -1,
  told: [],
  opened: [],
  texts: [],
  cant: [],
  alertedAt: 0,
  alertAt: 0,
  undo: null,
  handler: -1,
  run: 0,
  runs: 0,
  seq: 0
});

// Contacts are known by their place in the list during an alert, so nobody leaves the list until it is over.
function dropContact(s, now, i) {
  if (anyLive(s)) return { error: 'An alert is active. Wait until it is over.' };
  const [gone] = s.contacts.splice(i, 1);
  s.undo = null;
  if (s.side) {
    s.side.undo = null;
    tidy(s, now);
  }
  return gone;
}
// Things a contact with their own account can do to someone else's list.
export const between = {
  join(s, now, { person, name }) {
    if (s.contacts.some(c => c.user === person)) return { error: 'You are already their contact.' };
    if (s.contacts.length >= MOST_CONTACTS) return { error: 'They already have the most contacts allowed.' };
    s.contacts.push({ name, app: true, user: person });
    return { messages: [letter(s, 'accepted', 0, name)], events: [`${name} accepted your invitation`] };
  },
  leave(s, now, { person }) {
    const i = s.contacts.findIndex(c => c.user === person);
    if (i < 0) return { error: 'You are not their contact.' };
    const gone = dropContact(s, now, i);
    return gone.error
      ? gone
      : { messages: [letter(s, 'left', 0, gone.name)], events: [`${gone.name} stopped being your contact`] };
  },
  // One request at a time. It never starts an alert.
  ask(s, now, { person }) {
    const c = s.contacts.find(x => x.user === person);
    if (!c) return { error: 'You are not their contact.' };
    if (s.noAsks) return { error: `${s.name} has turned off these requests.` };
    if (anyLive(s)) return { error: 'There is an active alert. Open it instead.' };
    if (s.ask && now - s.ask.at < 60 * MIN)
      return { error: `${s.name} has already been asked. You can ask again an hour after the last request.` };
    s.ask = { person, name: c.name, at: now };
    return { messages: [letter(s, 'ask', 0, c.name)], events: [`${c.name} asked if you are OK`] };
  }
};
const answerAsk = (s, now) => {
  const a = s.ask;
  s.ask = null;
  return a && s.contacts.some(c => c.user === a.person)
    ? { messages: [letter(s, 'askOk', a.person, a.name)], events: [`${a.name} told you are OK`] }
    : {};
};

export const actions = {
  ...one,
  begin(s, now, b) {
    if (s.phase !== 'off') return { error: 'Your check-ins are already on.' };
    s.phase = 'wait';
    const out = one.settings(s, now, b);
    return out.error ? out : { events: ['Check-ins turned on'] };
  },
  stop(s, now) {
    if (anyLive(s)) return { error: 'An alert is active. Check in first.' };
    if (s.phase === 'off') return { error: 'Your check-ins are already off.' };
    const cancel = [{ run: s.run }, ...(s.side ? [{ run: s.side.run }] : [])];
    Object.assign(s, {
      phase: 'off',
      due: 0,
      base: 0,
      next: 0,
      quick: false,
      sos: false,
      undo: null,
      side: null,
      texts: []
    });
    return { events: ['Check-ins turned off'], cancel };
  },
  asks(s, now, { on }) {
    s.noAsks = !on;
    return { events: [on ? 'Contacts can ask if you are OK' : 'Contacts can no longer ask if you are OK'] };
  },
  // One tap answers everything that is waiting for an answer. A timer that is still running carries on.
  checkIn(s, now) {
    const answer = running(s) && !['wait', 'reminded'].includes(s.side.phase),
      waiting = ['wait', 'paused'].includes(s.phase) && !s.quick;
    const outs = [];
    s.undo = null;
    if (s.side) s.side.undo = null;
    if (answer) outs.push(onSide(s, t => one.checkIn(t, now)));
    if (!answer || !waiting) outs.push(one.checkIn(s, now));
    s.last = now;
    tidy(s, now);
    outs.push(answerAsk(s, now));
    return join(...outs);
  },
  startTimer(s, now, { minutes }) {
    if (running(s)) return { error: 'A timer is already running.' };
    if (s.quick || anyLive(s)) return { error: 'Check in first, then start a timer.' };
    if (s.phase === 'off') return { error: 'Turn on your check-ins first.' };
    if (!TIMER_MINUTES.includes(+minutes)) return { error: 'Choose how long the timer runs.' };
    const due = now + minutes * MIN;
    s.runs += 1;
    s.side = {
      timer: true,
      phase: 'wait',
      due,
      base: due,
      next: due - 10 * MIN,
      quick: false,
      sos: false,
      turn: -1,
      told: [],
      opened: [],
      texts: [],
      cant: [],
      alertedAt: 0,
      alertAt: 0,
      undo: null,
      handler: -1,
      run: s.runs
    };
    return {
      events: [
        `Timer started for ${minutes < 60 ? `${minutes} minutes` : minutes == 60 ? '1 hour' : `${minutes / 60} hours`}`
      ]
    };
  },
  endTimer(s, now) {
    if (!running(s)) return { error: 'No timer is running.' };
    const out = onSide(s, t => one.checkIn(t, now));
    s.last = now;
    tidy(s, now);
    return join(out, answerAsk(s, now));
  },
  addTime: (s, now) =>
    running(s) ? onSide(s, t => one.postpone(t, now, { minutes: 30 })) : { error: 'No timer is running.' },
  quickTest: (s, now) =>
    running(s) ? { error: 'End your timer first, then start a quick test.' } : one.quickTest(s, now),
  // A call for help joins an alert that is already on, so contacts deal with one thing.
  sos: (s, now) => (!isLive(s) && s.side && isLive(s.side) ? onSide(s, t => one.sos(t, now)) : one.sos(s, now)),
  pause: (s, now, b) => (anyLive(s) ? { error: 'An alert is active. Check in first.' } : one.pause(s, now, b)),
  // Pretend contacts can be typed in. Real ones join by accepting an invitation, so here they can only be moved or removed.
  contacts(s, now, { list }) {
    if (
      anyLive(s) ||
      s.quick ||
      (running(s) && s.side.phase !== 'wait') ||
      !['wait', 'paused', 'off'].includes(s.phase)
    )
      return { error: 'Check in first, then change your contacts.' };
    const real = new Map(s.contacts.filter(c => c.user).map(c => [c.user, c]));
    const next = Array.isArray(list)
      ? list
          .slice(0, MOST_CONTACTS + 1)
          .map(c => (c?.user ? real.get(+c.user) : { name: clean(c?.name, 20), app: !!c?.app }))
      : [];
    if (next.some(c => !c)) return { error: 'That contact has left. Open this screen again.' };
    if (next.length > MOST_CONTACTS) return { error: `Choose up to ${MOST_CONTACTS} contacts.` };
    if (next.some(c => !c.name)) return { error: 'Give each contact a name.' };
    if (new Set(next.map(c => c.name.toLowerCase())).size !== next.length)
      return { error: 'Give each contact a different name.' };
    const gone = [...real.values()].filter(c => !next.includes(c));
    s.contacts = next;
    s.undo = null;
    if (s.side) {
      s.side.undo = null;
      tidy(s, now);
    }
    return { messages: gone.map(c => letter(s, 'removed', c.user, c.name)), events: ['Contacts changed'] };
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
export const trackOf = (s, run) => (owns(s, run) ? s : owns(s.side, run) ? sideOf(s) : null);
// The trip plan goes with an alert while its timer runs, or if the timer ran out during that alert.
export function planFor(s, run) {
  if (running(s) || s.side?.run === run || s.side?.undo?.state.run === run) return { ends: s.side.due };
  return s.lateTimer?.run === run ? { ends: s.lateTimer.ends } : null;
}
export const planNeeded = s => !!s.side || (!!s.lateTimer && owns(s, s.lateTimer.run));
