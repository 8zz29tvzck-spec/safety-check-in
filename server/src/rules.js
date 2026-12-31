// When each step happens, in minutes. Change timings here.
// textAfter: how long a contact who has the app gets to open the notification before we pay for a text.
export const TIMING = {
  normal: {
    remindBefore: 10,
    lastWarningBefore: 5,
    textAfter: 2,
    nextContactAfter: 5,
    updateAfter: 30,
    updateGrace: 10,
    repeatFor: 120,
    slowRepeat: 60,
    minimumWarning: 5
  },
  // The quick test runs the same steps in about seven minutes.
  quick: {
    remindBefore: 1,
    grace: 3,
    lastWarningBefore: 1,
    textAfter: 1,
    nextContactAfter: 2,
    updateAfter: 3,
    updateGrace: 2,
    repeatFor: 6,
    slowRepeat: 60,
    minimumWarning: 1
  }
};

// A check-in made up to this many minutes before one is due counts as that one.
export const EARLY = 60;

// What each message says. Change wording here.
export const WORDS = {
  reminder: p => ['Check-in due soon', `Check in by ${p.dueText}.`],
  alarm: p => [
    'Are you OK?',
    `You missed your ${p.dueText} check-in. ${p.first ? `Check in now, or we will alert ${p.first} at ${p.alertText}.` : 'You have no contacts for us to alert.'}`
  ],
  last: p => [
    'Last warning',
    p.first
      ? `We will alert ${p.first} at ${p.alertText}. Check in now if you are OK.`
      : 'Check in now if you are OK. You have no contacts for us to alert.'
  ],
  nobody: () => [
    'Still waiting for you',
    'You have no contacts, so nobody is checking on you. Check in, or call someone.'
  ],
  alert: p => [`${p.name} missed a check-in`, `Due ${p.dueText}, no answer. Open to see what to do.`],
  sos: p => [`${p.name} needs help`, `${p.name} asked for help at ${p.dueText}. Open to see what to do.`],
  again: p => [`Still no answer from ${p.name}`, 'Nobody has taken this on yet. Open to respond.'],
  handling: p => [`${p.who} is handling it`, `${p.who} is trying to reach ${p.name}.`],
  dropped: p => [
    `${p.who} is no longer handling it`,
    `Nobody may be trying to reach ${p.name} now. Open if you can help.`
  ],
  silent: p => [`No update from ${p.who}`, `Nobody may be trying to reach ${p.name} now. Open if you can help.`],
  update: p => [`Any news about ${p.name}?`, 'Open to give an update, or we will alert the next contact.'],
  clear: p => ['All clear', `${p.name} has checked in and is safe.`],
  testOver: p => ['The test is over', `${p.name} was trying out the app. Nothing was wrong.`],
  clearBy: p => ['All clear', `${p.who} has confirmed ${p.name} is safe.`],
  reopened: p => ['Alert active again', `The all clear for ${p.name} was a mistake. Open to respond.`],
  news: p => [`${p.who}: ${p.news}`, `An update about ${p.name}.`],
  paused: p => [`${p.name} paused check-ins`, `There will be no alerts until ${p.untilText}.`],
  // Messages between a person and someone who accepted their invitation.
  accepted: p => [`${p.who} is now your contact`, "We will alert them if you miss a check-in and don't answer."],
  left: p => [`${p.who} is no longer your contact`, 'Open the app to check who we would alert.'],
  removed: p => [`You are no longer ${p.name}'s contact`, "You won't get any more alerts about them."],
  unreached: p => [
    `${p.who} can't get alerts`,
    'Their notifications have stopped. Ask them to open the app and turn them on.'
  ],
  ask: p => [`${p.who} asks if you are OK`, "Open the app and tap I'm OK. This isn't an alert."],
  askOk: p => [`${p.name} is OK`, 'They answered your request.'],
  // Used instead of the words above when a timer runs out.
  timer: {
    reminder: p => ['Your timer ends soon', `End it by ${p.dueText}, or add more time.`],
    alarm: p => [
      'Are you OK?',
      `Your timer ended at ${p.dueText}. ${p.first ? `Tell us you are OK, or we will alert ${p.first} at ${p.alertText}.` : 'You have no contacts for us to alert.'}`
    ],
    alert: p => [`${p.name} didn't end a timer`, `It ended ${p.dueText}, no answer. Open to see what to do.`]
  },
  // Used when the user is told what a contact did.
  user: {
    handling: p => [`${p.who} is handling it`, 'Check in with your PIN if you are OK.'],
    dropped: p => [`${p.who} is no longer handling it`, 'We are still trying your contacts.'],
    silent: p => [`No update from ${p.who}`, 'We are trying your contacts again.'],
    news: p => [`${p.who}: ${p.news}`, 'Check in with your PIN if you are OK.'],
    clearBy: p => [`${p.who} said you are safe`, 'The alert has ended.'],
    reopened: p => ['Alert active again', `${p.who} took back the all clear.`],
    testOver: () => ['Your quick test has ended', 'Your usual check-ins carry on as before.']
  }
};
export const UPDATES = ['On my way', "I'm there now", "Can't get in"];

const MIN = 60000;

function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const o = Object.fromEntries(f.formatToParts(ms).map(x => [x.type, x.value]));
  return [+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second];
}
const asUTC = p => Date.UTC(...p);

// The instant a wall-clock time happens in a time zone. A time skipped by daylight saving moves later by the skipped amount.
export function localToUTC(y, mo, d, h, mi, tz) {
  const want = Date.UTC(y, mo, d, h, mi, 0),
    off = t => asUTC(parts(t, tz)) - Math.floor(t / 1000) * 1000;
  const a = want - off(want - 864e5),
    b = want - off(want + 864e5);
  const fits = [Math.min(a, b), Math.max(a, b)].filter(t => t + off(t) === want);
  return fits.length ? fits[0] : a;
}
// plan.days: 0 is Sunday. plan.every: hours between check-ins, counted from the set time. plan.quiet: no check-ins from the first time until the second.
export function nextDue(time, tz, after, plan = {}) {
  const mins = t => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const start = mins(time),
    step = plan.every ? plan.every * 60 : 1440,
    [y, mo, d] = parts(after, tz),
    found = [];
  const [from, to] = plan.every && plan.quiet ? plan.quiet.map(mins) : [0, 0];
  const quiet = m => (from < to ? m >= from && m < to : from > to && (m >= from || m < to));
  for (let i = 0; i < 9 && !found.length; i++) {
    const day = new Date(Date.UTC(y, mo, d + i));
    if (!plan.every && plan.days && !plan.days.includes(day.getUTCDay())) continue;
    for (let m = start % step; m < 1440; m += step) {
      if (quiet(m)) continue;
      const t = localToUTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), Math.floor(m / 60), m % 60, tz);
      if (t > after) found.push(t);
    }
  }
  if (!found.length) throw new Error('No next check-in found');
  return Math.min(...found);
}
export const clockText = (ms, tz) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(ms)
    .replace(/\u202f/g, ' ');

export function goodZone(tz) {
  try {
    return typeof tz === 'string' && !!tz && !!new Intl.DateTimeFormat('en-AU', { timeZone: tz });
  } catch {
    return false;
  }
}
const zoneName = tz => tz.split('/').at(-1).replace(/_/g, ' ');

export const isLive = s => s.phase === 'alert' || s.phase === 'handling';
// The parts of the state that belong to one alert. Everything else is kept when an all clear is undone.
const ALERT = [
  'phase',
  'due',
  'base',
  'next',
  'quick',
  'sos',
  'turn',
  'told',
  'opened',
  'texts',
  'cant',
  'alertedAt',
  'alertAt',
  'handler',
  'asked',
  'run',
  'held',
  'testEnds'
];
const timing = s => ({ ...TIMING[s.quick ? 'quick' : 'normal'], ...(s.quick ? {} : { grace: s.grace }) });

function talk(s, kind, extra = {}) {
  const list = extra.toUser && WORDS.user[kind] ? WORDS.user : s.timer && WORDS.timer[kind] ? WORDS.timer : WORDS;
  const [title, body] = list[kind]({
    name: s.name,
    first: s.contacts[0]?.name || '',
    dueText: clockText(s.due, s.tz),
    alertText: clockText(s.alertAt || s.due, s.tz),
    ...extra
  });
  return { title, body };
}
// Each message has its own number, kept in the saved state. A step that runs twice gives the same number, so it is stored and sent once.
const number = s => (s.seq += 1);
const byId = (s, id) => s.contacts.find(c => c.id === id);
const toUser = (s, kind, extra) => ({
  id: number(s),
  to: 'user',
  run: s.run,
  quick: !!s.quick,
  kind,
  ...talk(s, kind, { ...extra, toUser: true })
});
// contact: their permanent id, which never changes and is never used again.
const toContact = (s, contact, kind, extra, by = 'app') => ({
  id: number(s),
  to: 'contact',
  contact,
  who: byId(s, contact).name,
  person: byId(s, contact).user || 0,
  run: s.run,
  quick: !!s.quick,
  kind,
  by,
  ...talk(s, kind, extra)
});

// A message to one person that isn't part of an alert. person 0 is the user themselves.
export const letter = (s, kind, person, who, extra) => ({
  id: number(s),
  to: person ? 'person' : 'user',
  person,
  who,
  run: 0,
  kind,
  ...talk(s, kind, { who, ...extra })
});

// Contacts with the app get a free notification. Those without it, or who haven't opened one yet, get a text.
const reach = (s, id) => (byId(s, id).app && (!s.told.includes(id) || s.opened.includes(id)) ? 'app' : 'text');
// Asks a contact to act. A text follows if the notification isn't opened in time.
function ask(s, id, kind, now, out) {
  const by = reach(s, id);
  s.texts = s.texts.filter(t => t.i !== id);
  if (by === 'app') s.texts.push({ i: id, kind, at: now + timing(s).textAfter * MIN });
  out.messages.push(toContact(s, id, kind, {}, by));
  return by;
}
export const nextAt = s => Math.min(s.next || Infinity, (s.quick && s.testEnds) || Infinity, ...s.texts.map(t => t.at));
// A contact looked at this alert. Nothing changes if they had already.
export function open(s, id) {
  if (!isLive(s) || !s.told.includes(id) || (s.opened.includes(id) && !s.texts.some(t => t.i === id))) return null;
  s.texts = s.texts.filter(t => t.i !== id);
  if (!s.opened.includes(id)) s.opened.push(id);
  return { events: [`${byId(s, id).name} opened the alert`] };
}

// Nothing is wrong, and nothing is being tested or paused.
export const calm = () => ({
  quick: false,
  held: null,
  testEnds: 0,
  sos: false,
  alertAt: 0,
  alertedAt: 0,
  turn: -1,
  told: [],
  opened: [],
  texts: [],
  cant: [],
  handler: -1,
  asked: false,
  undo: null,
  pausedUntil: 0
});
function schedule(s, after) {
  // A timer happens once. It has nothing to go back to.
  const due = s.timer ? s.due : nextDue(s.time, s.tz, after, s);
  Object.assign(s, {
    phase: s.timer ? 'done' : 'wait',
    due,
    base: due,
    next: s.timer ? 0 : due - TIMING.normal.remindBefore * MIN,
    ...calm()
  });
  if (!s.timer) s.run = s.runs = s.runs + 1;
}

// A quick test sets the usual check-ins aside, and they come back exactly as they were, even if that time has now passed.
export const TEST_MINUTES = 15;
function endTest(s, now) {
  const { held } = s;
  schedule(s, now);
  if (held) Object.assign(s, held);
}
const testOver = (s, now) => {
  const out = { messages: [], events: ['Quick test ended by itself'], cancel: { run: s.run } };
  resolve(s, now, 'testOver', '', out);
  out.messages.push(toUser(s, 'testOver'));
  endTest(s, now);
  return out;
};

// Alerts the next contact in the list who hasn't said they can't help.
function alertNext(s, now, out) {
  const t = timing(s),
    list = s.contacts,
    n = list.length;
  if (list.every(c => s.cant.includes(c.id))) s.cant = [];
  let i = (list.findIndex(c => c.id === s.turn) + 1) % n;
  while (s.cant.includes(list[i].id)) i = (i + 1) % n;
  const { id } = list[i],
    again = s.told.includes(id);
  s.alertedAt ||= now;
  Object.assign(s, {
    phase: 'alert',
    turn: id,
    handler: -1,
    next: now + (now - s.alertedAt >= t.repeatFor * MIN ? t.slowRepeat : t.nextContactAfter) * MIN
  });
  tell(s, list[i], again ? 'again' : s.sos ? 'sos' : 'alert', now, out);
}
function tell(s, { id, name, user }, kind, now, out) {
  const by = ask(s, id, kind, now, out),
    again = s.told.includes(id);
  if (!again) s.told.push(id);
  out.events.push(`${name} alerted${again ? ' again' : ''} by ${by === 'app' || user ? 'notification' : 'text'}`);
}
// A call for help to every contact at once.
function tellEveryone(s, now, out) {
  s.contacts.forEach(c => tell(s, c, 'sos', now, out));
}
// Whoever was handling it no longer is. Everyone who thought they were is told, except contacts who have just been asked to act.
// kind: "dropped" if they said so or left, "silent" if they stopped answering.
function tellDropped(s, id, who, kind, out) {
  const asked = out.messages.map(m => m.contact);
  for (const x of s.told)
    if (x !== id && !asked.includes(x)) out.messages.push(toContact(s, x, kind, { who }, reach(s, x)));
}
function cannotHelp(s, id, now, out) {
  const handling = s.handler === id;
  s.cant.push(id);
  s.texts = s.texts.filter(x => x.i !== id);
  if (s.contacts.every(c => s.cant.includes(c.id))) {
    Object.assign(s, { phase: 'alert', handler: -1, next: now + timing(s).nextContactAfter * MIN });
    out.events.push('Nobody can help yet. Trying everyone again soon');
  } else if (s.turn === id) alertNext(s, now, out);
  if (!handling) return;
  const { name: who } = byId(s, id);
  tellDropped(s, id, who, 'dropped', out);
  out.messages.push(toUser(s, 'dropped', { who }));
}
// Takes contacts out of one alert, or out of the record that an all clear would bring back. If they were next or handling it, the next contact is alerted now.
// before: the list as it was, to keep the order.
export function withdraw(s, gone, before, now, out) {
  const left = id => gone.includes(id),
    handler = before.find(c => c.id === s.handler && left(c.id)),
    waiting = isLive(s) && left(s.turn);
  if (left(s.turn)) {
    const earlier = before
      .slice(
        0,
        before.findIndex(c => c.id === s.turn)
      )
      .filter(c => !left(c.id));
    s.turn = earlier.at(-1)?.id ?? -1;
  }
  for (const k of ['told', 'opened', 'cant']) s[k] = s[k].filter(id => !left(id));
  s.texts = s.texts.filter(t => !left(t.i));
  if (left(s.handler)) s.handler = -1;
  if (s.undo) {
    if (left(s.undo.by)) s.undo = null;
    else withdraw(s.undo.state, gone, before, now, null);
  }
  if (!out || !isLive(s)) return;
  // With nobody left to alert, the person is reminded instead.
  if (!s.contacts.length) Object.assign(s, { phase: 'last', next: now });
  else {
    if (waiting) alertNext(s, now, out);
    if (handler) tellDropped(s, handler.id, handler.name, 'dropped', out); // The person hears that they left.
  }
}

// Runs every step that is due. Late steps keep a warning gap, so a server delay never skips straight to alerting contacts.
// busy: contacts are already dealing with another alert for this person, so a second one is not started.
export function advance(state, now, busy = false) {
  const s = structuredClone(state),
    out = s.quick && now >= s.testEnds ? testOver(s, now) : { messages: [], events: [] };
  for (const t of s.texts.filter(t => t.at <= now)) {
    out.messages.push(toContact(s, t.i, t.kind, {}, 'text'));
    out.events.push(
      `${byId(s, t.i).name} sent ${byId(s, t.i).user ? 'a second notification, because the first' : 'a text, because the notification'} was not opened`
    );
  }
  s.texts = s.texts.filter(t => t.at > now);
  for (let i = 0; i < 6 && s.next && s.next <= now; i++) {
    const t = timing(s),
      gap = planned => Math.max(planned, now + t.minimumWarning * MIN);
    const end = s.due + t.grace * MIN;
    if (s.phase === 'paused') {
      schedule(s, now);
      out.events.push('Check-ins resumed');
    } else if (s.phase === 'wait') {
      if (now >= s.due) {
        s.phase = 'reminded';
        s.next = s.due;
        continue;
      }
      s.phase = 'reminded';
      s.next = s.due;
      out.messages.push(toUser(s, 'reminder'));
      out.events.push(s.timer ? 'Timer reminder sent' : 'Reminder sent');
    } else if (s.phase === 'reminded') {
      const lastAt = end - t.lastWarningBefore * MIN;
      s.phase = 'late';
      s.next = now > s.due + 2 * MIN ? gap(lastAt) : lastAt;
      s.alertAt = Math.max(end, s.next + t.lastWarningBefore * MIN);
      out.messages.push(toUser(s, 'alarm'));
      out.events.push(s.timer ? 'Timer ran out' : 'Missed check-in');
    } else if (s.phase === 'late') {
      s.phase = 'last';
      s.next = s.alertAt = Math.max(s.alertAt, now + (now > s.next + 2 * MIN ? t.minimumWarning : 0) * MIN);
      out.messages.push(toUser(s, 'last'));
      out.events.push('Last warning sent');
    } else if (s.phase === 'last') {
      if (!s.contacts.length) {
        s.next = now + 60 * MIN;
        out.messages.push(toUser(s, 'nobody'));
        out.events.push('Nobody to alert. Reminded you again');
      } else if (busy) {
        schedule(s, now);
        out.events.push('Your contacts were already alerted, so we did not start a second alert');
      } else alertNext(s, now, out);
    } else if (s.phase === 'alert') alertNext(s, now, out);
    else if (s.phase === 'handling') {
      if (!s.asked) {
        s.asked = true;
        s.next = now + t.updateGrace * MIN;
        ask(s, s.handler, 'update', now, out);
        out.events.push(`${byId(s, s.handler).name} asked for an update`);
      } else {
        const { id, name: who } = byId(s, s.handler);
        s.turn = id;
        alertNext(s, now, out);
        tellDropped(s, id, who, 'silent', out);
        out.messages.push(toUser(s, 'silent', { who }));
      }
    } else break;
    if (s.next > now) break;
  }
  return { state: s, ...out };
}

export const TIMER_MINUTES = [30, 60, 120, 240];
function resolve(s, now, kind, who, out, skip = -1) {
  for (const id of s.told) if (id !== skip) out.messages.push(toContact(s, id, kind, { who }, reach(s, id)));
}

// Goes back to the usual check-ins once an alert, a missed check-in or a test is over.
// from: check-ins up to then need no answer.
const settle = (s, now, from = now) => (s.quick ? endTest(s, now) : schedule(s, s.sos ? from : Math.max(from, s.due)));
// Too soon to count as the next check-in.
export const tooEarly = (s, now) => s.phase === 'wait' && s.due - now > EARLY * MIN;

// What each action does to one track. Whether it is allowed is decided in allowed.js. Only the request itself is checked here.
export const moves = {
  checkIn(s, now) {
    const out = { messages: [], events: [], cancel: { run: s.run } },
      live = isLive(s),
      quick = s.quick,
      from = now + EARLY * MIN;
    s.last = now;
    s.undo = null; // The person has answered, so an earlier all clear stands.
    if (tooEarly(s, now) && !quick && !s.timer) return { events: ['Checked in early'] };
    if (s.phase === 'paused') {
      schedule(s, from);
      return { ...out, events: ['Checked in and resumed'] };
    }
    if (live) resolve(s, now, 'clear', '', out);
    out.events.push(
      live
        ? 'Checked in late. Contacts told you are safe'
        : quick
          ? 'Checked in. Quick test ended'
          : s.timer
            ? 'Timer ended'
            : 'Checked in'
    );
    settle(s, now, from);
    return out;
  },
  quickTest(s, now) {
    const t = TIMING.quick,
      cancel = { run: s.run },
      { phase, due, base, next, pausedUntil } = s;
    schedule(s, now);
    Object.assign(s, {
      quick: true,
      held: { phase, due, base, next, pausedUntil },
      testEnds: now + TEST_MINUTES * MIN,
      due: now + 2 * MIN,
      next: now + (2 - t.remindBefore) * MIN
    });
    return { events: ['Quick test started'], cancel };
  },
  sos(s, now) {
    const out = { messages: [], events: ['You asked for help'], cancel: { run: s.run } };
    if (isLive(s)) {
      // The alert that is already on becomes a call for help. A test stops being one.
      const handled = s.phase === 'handling' && !s.quick;
      Object.assign(s, {
        sos: true,
        due: now,
        alertedAt: now,
        quick: false,
        held: null,
        testEnds: 0,
        cant: [],
        asked: false,
        ...(handled ? {} : { phase: 'alert', handler: -1 }),
        // Reminders start again from the first contact, unless someone is handling it.
        ...(s.helpAll && !handled ? { turn: -1 } : {})
      });
      s.next = now + (handled ? TIMING.normal.updateAfter : TIMING.normal.nextContactAfter) * MIN;
      if (s.helpAll) tellEveryone(s, now, out);
      else s.told.forEach(id => ask(s, id, 'sos', now, out));
      return out;
    }
    schedule(s, now);
    Object.assign(s, { sos: true, due: now });
    if (s.helpAll) {
      Object.assign(s, { phase: 'alert', alertedAt: now, next: now + TIMING.normal.nextContactAfter * MIN });
      tellEveryone(s, now, out);
    } else alertNext(s, now, out);
    return out;
  },
  pause(s, now, { hours, tell }) {
    const h = Math.min(168, Math.max(1, Math.round(+hours || 24)));
    const cancel = { run: s.run },
      until = now + h * 60 * MIN,
      untilText = new Intl.DateTimeFormat('en-AU', {
        timeZone: s.tz,
        weekday: 'long',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      })
        .format(until)
        .replace(/\u202f/g, ' ');
    schedule(s, now);
    Object.assign(s, { phase: 'paused', pausedUntil: until, next: until });
    return {
      messages: tell ? s.contacts.map(c => toContact(s, c.id, 'paused', { untilText }, c.app ? 'app' : 'text')) : [],
      events: [`Paused for ${h} hours${tell ? '. Contacts told' : ''}`],
      cancel
    };
  },
  resume(s, now) {
    schedule(s, now);
    return { events: ['Check-ins resumed'] };
  },
  // Moves only this check-in. The ones after it stay the same.
  postpone(s, now, { minutes }) {
    const m = +minutes;
    if (![30, 60, 120].includes(m)) return { error: 'Choose how much more time you need.' };
    const due = (s.timer ? s.due : s.base) + m * MIN,
      cancel = { run: s.run };
    if (due <= now) return { error: 'That time has already passed. Check in instead.' };
    if (s.timer && due > now + 1440 * MIN) return { error: 'A timer can run for up to 24 hours.' };
    s.run = s.runs = s.runs + 1;
    Object.assign(s, {
      phase: 'wait',
      due,
      next: Math.max(now, due - TIMING.normal.remindBefore * MIN),
      alertAt: 0
    });
    return {
      events: [s.timer ? `Timer extended to ${clockText(due, s.tz)}` : `Check-in moved to ${clockText(due, s.tz)}`],
      cancel
    };
  },
  settings(s, now, b) {
    const clock = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t),
      { time, grace, tz = s.tz } = b,
      moved = tz !== s.tz;
    const every = b.every ? +b.every : 0,
      days = Array.isArray(b.days) ? [...new Set(b.days.map(Number))].sort() : null,
      quiet = Array.isArray(b.quiet) ? b.quiet : null;
    if (!clock(time) || ![15, 30, 60].includes(+grace)) return { error: 'Choose a time and a response time.' };
    if (![0, 4, 6, 8, 12].includes(every)) return { error: 'Choose how often to check in.' };
    if (days && (!days.length || days.some(d => !(d >= 0 && d <= 6 && d % 1 === 0))))
      return { error: 'Choose at least one day.' };
    if (quiet && (quiet.length !== 2 || !quiet.every(clock)))
      return { error: 'Choose when quiet hours start and end.' };
    if (moved && !goodZone(tz)) return { error: 'That time zone was not recognised.' };
    const plan = { every, days: every || !days || days.length === 7 ? null : days, quiet: every ? quiet : null };
    try {
      nextDue(time, tz, now, plan);
    } catch {
      return { error: 'Quiet hours cover every check-in. Make them shorter.' };
    }
    Object.assign(s, { time, grace: +grace, tz, ...plan });
    const out = { events: [moved ? `Schedule changed. Your time zone is now ${zoneName(tz)}` : 'Schedule changed'] };
    // A pause carries on, so what contacts were told about it still goes out.
    if (s.phase === 'wait') {
      out.cancel = { run: s.run };
      schedule(s, now);
    }
    return out;
  }
};

// What each answer from a contact does. allowed.js decides who may give it.
const seenBy = (s, id) => {
  if (!s.opened.includes(id)) s.opened.push(id);
  return byId(s, id).name;
};
export const contactMoves = {
  handle(s, now, { id }) {
    const out = { messages: [], events: [] },
      who = seenBy(s, id),
      fresh = s.phase !== 'handling';
    Object.assign(s, {
      phase: 'handling',
      handler: id,
      turn: id,
      asked: false,
      cant: s.cant.filter(x => x !== id),
      texts: [],
      next: now + timing(s).updateAfter * MIN
    });
    if (fresh) {
      resolve(s, now, 'handling', who, out, id);
      out.messages.push(toUser(s, 'handling', { who }));
    }
    out.events.push(fresh ? `${who} is handling it` : `${who} is still checking`);
    return out;
  },
  news(s, now, { id, news }) {
    if (!UPDATES.includes(news)) return { error: 'Choose an update.' };
    const who = seenBy(s, id);
    Object.assign(s, { asked: false, texts: [], next: now + timing(s).updateAfter * MIN });
    const others = s.told.filter(x => x !== id).map(x => toContact(s, x, 'news', { who, news }, reach(s, x)));
    return { messages: [...others, toUser(s, 'news', { who, news })], events: [`${who}: ${news}`] };
  },
  cant(s, now, { id }) {
    const who = seenBy(s, id),
      out = { messages: [], events: [`${who} can't help`] };
    if (s.cant.includes(id)) return { events: [] };
    cannotHelp(s, id, now, out);
    return out;
  },
  safe(s, now, { id }) {
    const who = seenBy(s, id),
      out = { messages: [], events: [`${who} said you are safe`], cancel: { run: s.run } },
      state = structuredClone(Object.fromEntries(ALERT.map(k => [k, s[k]])));
    resolve(s, now, 'clearBy', who, out, id);
    out.messages.push(toUser(s, 'clearBy', { who }));
    settle(s, now);
    s.undo = { by: id, until: now + 30 * MIN, state };
    return out;
  },
  undo(s, now, { id }) {
    const out = { messages: [], events: [] },
      who = byId(s, id).name,
      old = s.undo.state,
      today = s.run;
    Object.assign(s, old, { undo: null, handler: id, turn: id, phase: 'handling', asked: false, texts: [] });
    s.next = now + timing(s).updateAfter * MIN;
    resolve(s, now, 'reopened', who, out, id);
    out.messages.push(toUser(s, 'reopened', { who }));
    out.cancel = [{ run: old.run, all: true }, { run: today }];
    out.events.push(`${who} undid the all clear`);
    return out;
  }
};

// What a screen may show about an alert. Screens never read the record itself.
export function describe(s) {
  const live = isLive(s),
    state = id =>
      s.handler === id ? 'handling' : s.cant.includes(id) ? 'cant' : s.opened.includes(id) ? 'opened' : 'told';
  return {
    live,
    told: live ? s.told.map(id => ({ name: byId(s, id).name, state: state(id) })) : [],
    handler: live ? byId(s, s.handler)?.name || '' : ''
  };
}
// The same for one contact, from the link they were sent. run: the alert their link belongs to.
export function describeTo(s, run, id, now) {
  const live = s.run === run && isLive(s) && s.told.includes(id),
    canUndo = !live && s.undo?.by === id && s.undo.state.run === run && s.undo.until > now;
  return {
    live,
    canUndo,
    handling: live && s.phase === 'handling' ? (s.handler === id ? 'you' : byId(s, s.handler).name) : '',
    cant: live && s.cant.includes(id)
  };
}
