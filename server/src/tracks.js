// A person's usual check-ins and one timer can run side by side. Each is a "track" with the same steps (rules.js).
// The usual check-ins are the state itself. The timer is kept in state.side.
import { oneLine } from './text.js';
import {
  TIMER_MINUTES,
  advance,
  isLive,
  letter,
  calm,
  moves as one,
  nextAt,
  open,
  tooEarly,
  withdraw
} from './rules.js';

const MIN = 60000;
const SHARED = ['name', 'tz', 'contacts', 'time', 'grace', 'every', 'days', 'quiet', 'method', 'helpAll'];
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

export const MOST_CONTACTS = 5;
// A new person has no check-ins until they choose a time. ids: how many contacts they have ever had.
export const blank = (name, tz) => ({
  name,
  tz,
  contacts: [],
  time: '09:00',
  grace: 30,
  every: 0,
  days: null,
  quiet: null,
  method: 'tap',
  noAsks: false,
  helpAll: true, // Get help now alerts every contact at once, not one after another.
  ask: null,
  last: 0,
  phase: 'off',
  due: 0,
  base: 0,
  next: 0,
  ...calm(),
  side: null,
  run: 0,
  runs: 0,
  seq: 0,
  ids: 0
});
// A contact keeps the id they are given here, and nobody gets it again.
export const addContact = (s, contact) => s.contacts.push({ id: s.ids++, ...contact });
// Brings a record saved by an older version up to date, so nothing else needs to allow for one.
export function upgrade(old) {
  const s = { ...blank(old.name, old.tz), ...old };
  // Contacts used to be known by their place in the list. Those places become the ids, so links already sent still work.
  // Later, a contact has none only if an older version of the server added them.
  s.ids = old.ids ?? 0;
  s.contacts = s.contacts.map(c => (c.id == null ? { ...c, id: s.ids++ } : c));
  return s;
}
// Changes the list. Anyone who is gone from it leaves every alert too, and those still in it carry on.
function setContacts(s, now, list) {
  const before = s.contacts,
    gone = before.filter(c => !list.some(x => x.id === c.id)),
    ids = gone.map(c => c.id),
    out = { messages: [], events: [], cancel: gone.filter(c => c.user).map(c => ({ person: c.user })) };
  s.contacts = list;
  withdraw(s, ids, before, now, out);
  if (s.side) {
    onSide(s, t => withdraw(t, ids, before, now, out) || {});
    tidy(s, now);
  }
  return out;
}
// Things a contact with their own account can do to someone else's list.
export const between = {
  join(s, now, { person, name }) {
    if (s.contacts.some(c => c.user === person)) return { error: 'You are already their contact.' };
    if (s.contacts.length >= MOST_CONTACTS) return { error: 'They already have the most contacts allowed.' };
    addContact(s, { name, app: true, user: person });
    return { messages: [letter(s, 'accepted', 0, name)], events: [`${name} accepted your invitation`] };
  },
  leave(s, now, { person }) {
    const gone = s.contacts.find(c => c.user === person);
    if (!gone) return { error: 'You are not their contact.' };
    const told = { messages: [letter(s, 'left', 0, gone.name)], events: [`${gone.name} stopped being your contact`] };
    return join(
      told,
      setContacts(
        s,
        now,
        s.contacts.filter(c => c !== gone)
      )
    );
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
// Notices when a real contact's notifications stop or start again. reachable: everyone whose notifications are on.
// Someone who has never had them on is not news: the app shows that until they do.
export function noteReach(s, reachable) {
  const out = { messages: [], events: [] },
    changed = s.contacts.filter(c => c.user && !!c.reached !== reachable.has(c.user));
  for (const c of changed) {
    if (c.reached) {
      out.messages.push(letter(s, 'unreached', 0, c.name));
      out.events.push(`${c.name} can't get alerts, because their notifications have stopped`);
    } else if (c.reached === false) out.events.push(`${c.name} can get alerts again`);
    c.reached = !c.reached;
  }
  return changed.length ? out : null;
}
const answerAsk = (s, now) => {
  const a = s.ask;
  s.ask = null;
  return a && s.contacts.some(c => c.user === a.person)
    ? { messages: [letter(s, 'askOk', a.person, a.name)], events: [`${a.name} told you are OK`] }
    : {};
};

// What each action does. Whether it is allowed is decided in allowed.js.
export const moves = {
  ...one,
  begin(s, now, b) {
    s.phase = 'wait';
    const out = one.settings(s, now, b);
    return out.error ? out : { events: ['Check-ins turned on'] };
  },
  stop(s, now) {
    const cancel = [{ run: s.run }, ...(s.side ? [{ run: s.side.run }] : [])];
    Object.assign(s, {
      phase: 'off',
      due: 0,
      base: 0,
      next: 0,
      ...calm(),
      side: null
    });
    return { events: ['Check-ins turned off'], cancel };
  },
  asks(s, now, { on }) {
    s.noAsks = !on;
    return { events: [on ? 'Contacts can ask if you are OK' : 'Contacts can no longer ask if you are OK'] };
  },
  helpOrder(s, now, { all }) {
    if (typeof all !== 'boolean') return { error: 'Choose who we alert first.' };
    s.helpAll = all;
    return { events: [all ? 'Get help now alerts all contacts at once' : 'Get help now alerts contacts in order'] };
  },
  // One tap answers everything that is waiting for an answer. A timer that is still running carries on.
  checkIn(s, now) {
    const answer = running(s) && !['wait', 'reminded'].includes(s.side.phase),
      waiting = (s.phase === 'paused' || tooEarly(s, now)) && !s.quick;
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
    if (!TIMER_MINUTES.includes(+minutes)) return { error: 'Choose how long the timer runs.' };
    const due = now + minutes * MIN;
    s.runs += 1;
    s.side = {
      timer: true,
      phase: 'wait',
      due,
      base: due,
      next: due - 10 * MIN,
      ...calm(),
      run: s.runs
    };
    return {
      events: [
        `Timer started for ${minutes < 60 ? `${minutes} minutes` : minutes == 60 ? '1 hour' : `${minutes / 60} hours`}`
      ]
    };
  },
  endTimer(s, now) {
    const out = onSide(s, t => one.checkIn(t, now));
    s.last = now;
    tidy(s, now);
    return join(out, answerAsk(s, now));
  },
  addTime: (s, now) => onSide(s, t => one.postpone(t, now, { minutes: 30 })),
  // A call for help joins an alert that is already on, so contacts deal with one thing.
  sos: (s, now) => (!isLive(s) && s.side && isLive(s.side) ? onSide(s, t => one.sos(t, now)) : one.sos(s, now)),
  // Pretend contacts can be typed in. Real ones join by accepting an invitation, so here they can only be moved or removed.
  contacts(s, now, { list }) {
    const known = c => s.contacts.find(x => (c?.user ? x.user === +c.user : !x.user && x.id === c?.id));
    const next = Array.isArray(list)
      ? list
          .slice(0, MOST_CONTACTS + 1)
          .map(c => (c?.user ? known(c) : { id: known(c)?.id, name: oneLine(c?.name, 20), app: !!c?.app }))
      : [];
    if (next.some(c => !c)) return { error: 'That contact has left. Open this screen again.' };
    if (next.length > MOST_CONTACTS) return { error: `Choose up to ${MOST_CONTACTS} contacts.` };
    if (next.some(c => !c.name)) return { error: 'Give each contact a name.' };
    if (new Set(next.map(c => c.name.toLowerCase())).size !== next.length)
      return { error: 'Give each contact a different name.' };
    for (const c of next) c.id ??= s.ids++;
    const gone = s.contacts.filter(c => c.user && !next.includes(c)),
      out = setContacts(s, now, next);
    return join({ messages: gone.map(c => letter(s, 'removed', c.user, c.name)), events: ['Contacts changed'] }, out);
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
export const opened = (s, run, id) => onRun(s, run, t => (t.run === run ? open(t, id) : null));
export const trackOf = (s, run) => (owns(s, run) ? s : owns(s.side, run) ? sideOf(s) : null);
// The trip plan goes with an alert while its timer runs, or if the timer ran out during that alert.
export function planFor(s, run) {
  if (running(s) || s.side?.run === run || s.side?.undo?.state.run === run) return { ends: s.side.due };
  return s.lateTimer?.run === run ? { ends: s.lateTimer.ends } : null;
}
export const planNeeded = s => !!s.side || (!!s.lateTimer && owns(s, s.lateTimer.run));
