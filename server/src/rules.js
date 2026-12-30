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
  nobody: () => ['Still waiting for you', 'You have no contacts, so nobody has been told. Check in, or call someone.'],
  alert: p => [`${p.name} missed a check-in`, `Due ${p.dueText}, no answer. Open to see what to do.`],
  sos: p => [`${p.name} needs help`, `${p.name} asked for help at ${p.dueText}. Open to see what to do.`],
  again: p => [`Still no answer from ${p.name}`, 'Nobody has taken this on yet. Open to respond.'],
  handling: p => [`${p.who} is handling it`, `${p.who} is trying to reach ${p.name}.`],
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
const number = s => (s.seq = (s.seq || 0) + 1);
const toUser = (s, kind, extra) => ({
  id: number(s),
  to: 'user',
  run: s.run,
  quick: !!s.quick,
  kind,
  ...talk(s, kind, { ...extra, toUser: true })
});
const toContact = (s, i, kind, extra, by = 'app') => ({
  id: number(s),
  to: 'contact',
  contact: i,
  who: s.contacts[i].name,
  person: s.contacts[i].user || 0,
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
const reach = (s, i) => (s.contacts[i].app && (!s.told.includes(i) || s.opened.includes(i)) ? 'app' : 'text');
// Asks a contact to act. A text follows if the notification isn't opened in time.
function ask(s, i, kind, now, out) {
  const by = reach(s, i);
  s.texts = s.texts.filter(t => t.i !== i);
  if (by === 'app') s.texts.push({ i, kind, at: now + timing(s).textAfter * MIN });
  out.messages.push(toContact(s, i, kind, {}, by));
  return by;
}
export const nextAt = s => Math.min(s.next || Infinity, (s.quick && s.testEnds) || Infinity, ...s.texts.map(t => t.at));
export function open(s, i) {
  s.texts = s.texts.filter(t => t.i !== i);
  if (!s.opened.includes(i)) s.opened.push(i);
  return { events: [`${s.contacts[i].name} opened the alert`] };
}
export const unopened = (s, i) => !s.opened.includes(i) || s.texts.some(t => t.i === i);

function schedule(s, after) {
  // A timer happens once. It has nothing to go back to.
  const due = s.timer ? s.due : nextDue(s.time, s.tz, after, s);
  Object.assign(s, {
    phase: s.timer ? 'done' : 'wait',
    due,
    base: due,
    next: s.timer ? 0 : due - TIMING.normal.remindBefore * MIN,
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
    pausedUntil: 0,
    held: null,
    testEnds: 0
  });
  if (!s.timer) s.run = s.runs = (s.runs || 0) + 1;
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

function alertNext(s, now, out) {
  const t = timing(s),
    n = s.contacts.length;
  if (s.cant.length === n) s.cant = [];
  let i = (s.turn + 1) % n;
  while (s.cant.includes(i)) i = (i + 1) % n;
  const again = s.told.includes(i);
  s.alertedAt ||= now;
  Object.assign(s, {
    phase: 'alert',
    turn: i,
    handler: -1,
    next: now + (now - s.alertedAt >= t.repeatFor * MIN ? t.slowRepeat : t.nextContactAfter) * MIN
  });
  const by = ask(s, i, again ? 'again' : s.sos ? 'sos' : 'alert', now, out);
  if (!again) s.told.push(i);
  out.events.push(
    `${s.contacts[i].name} alerted${again ? ' again' : ''} by ${by === 'app' || s.contacts[i].user ? 'notification' : 'text'}`
  );
}

// Runs every step that is due. Late steps keep a warning gap, so a server delay never skips straight to alerting contacts.
// busy: contacts are already dealing with another alert for this person, so a second one is not started.
export function advance(state, now, busy = false) {
  const s = structuredClone(state),
    out = s.quick && now >= (s.testEnds || 0) ? testOver(s, now) : { messages: [], events: [] };
  for (const t of s.texts.filter(t => t.at <= now)) {
    out.messages.push(toContact(s, t.i, t.kind, {}, 'text'));
    out.events.push(
      `${s.contacts[t.i].name} sent ${s.contacts[t.i].user ? 'a second notification, because the first' : 'a text, because the notification'} was not opened`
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
        out.events.push(`${s.contacts[s.handler].name} asked for an update`);
      } else {
        s.turn = s.handler;
        alertNext(s, now, out);
      }
    } else break;
    if (s.next > now) break;
  }
  return { state: s, ...out };
}

export const TIMER_MINUTES = [30, 60, 120, 240];
function resolve(s, now, kind, who, out, skip = -1) {
  s.told.filter(i => i !== skip).forEach(i => out.messages.push(toContact(s, i, kind, { who }, reach(s, i))));
}

// Goes back to the usual check-ins once an alert, a missed check-in or a test is over.
const settle = (s, now) => (s.quick ? endTest(s, now) : schedule(s, s.sos ? now : Math.max(now, s.due)));

export const actions = {
  start(s, now) {
    schedule(s, now);
    return { events: ['Check-ins started'] };
  },
  checkIn(s, now) {
    const out = { messages: [], events: [], cancel: { run: s.run } },
      live = isLive(s),
      quick = s.quick;
    s.last = now;
    s.undo = null; // The person has answered, so an earlier all clear stands.
    if (s.phase === 'wait' && !quick && !s.timer) return { events: ['Checked in early'] };
    if (s.phase === 'paused') {
      schedule(s, now);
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
    settle(s, now);
    return out;
  },
  quickTest(s, now) {
    if (!['wait', 'paused'].includes(s.phase) || s.quick) return { error: 'Check in first, then start a quick test.' };
    if (s.next - now < TEST_MINUTES * MIN) return { error: 'Your next check-in is too close. Run the test after it.' };
    const t = TIMING.quick,
      cancel = { run: s.run },
      { phase, due, base, next, pausedUntil = 0 } = s;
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
    if (!s.contacts.length) return { error: 'You have no contacts to alert. In danger, call 000.' };
    const out = { messages: [], events: ['You asked for help'], cancel: { run: s.run } };
    if (isLive(s)) {
      if (s.sos) return { error: 'Your contacts have already been told you need help.' };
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
        ...(handled ? {} : { phase: 'alert', handler: -1 })
      });
      s.next = now + (handled ? TIMING.normal.updateAfter : TIMING.normal.nextContactAfter) * MIN;
      s.told.forEach(i => ask(s, i, 'sos', now, out));
      return out;
    }
    schedule(s, now);
    Object.assign(s, { sos: true, due: now });
    alertNext(s, now, out);
    return out;
  },
  pause(s, now, { hours, tell }) {
    if (isLive(s)) return { error: 'An alert is active. Check in first.' };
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
      messages: tell ? s.contacts.map((c, i) => toContact(s, i, 'paused', { untilText }, c.app ? 'app' : 'text')) : [],
      events: [`Paused for ${h} hours${tell ? '. Contacts told' : ''}`],
      cancel
    };
  },
  resume(s, now) {
    if (s.phase !== 'paused') return { error: 'Check-ins are not paused.' };
    schedule(s, now);
    return { events: ['Check-ins resumed'] };
  },
  // Moves only this check-in. The ones after it stay the same.
  postpone(s, now, { minutes }) {
    const m = +minutes;
    if (isLive(s) || s.quick || s.phase === 'paused') return { error: "This check-in can't be moved now." };
    if (![30, 60, 120].includes(m)) return { error: 'Choose how much more time you need.' };
    const due = (s.timer ? s.due : s.base || s.due) + m * MIN,
      cancel = { run: s.run };
    if (due <= now) return { error: 'That time has already passed. Check in instead.' };
    if (s.timer && due > now + 1440 * MIN) return { error: 'A timer can run for up to 24 hours.' };
    if (!s.timer && nextDue(s.time, s.tz, s.base || s.due, s) <= due)
      return { error: 'That is too close to your next check-in.' };
    const base = s.base || s.due;
    s.run = s.runs = s.runs + 1;
    Object.assign(s, {
      phase: 'wait',
      due,
      base,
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
    if (!['wait', 'paused'].includes(s.phase) || s.quick)
      return { error: 'Check in first, then change your settings.' };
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
  },
  contact(s, now, { i, action, news }) {
    const out = { messages: [], events: [] },
      who = s.contacts[i].name,
      t = timing(s);
    if (action === 'undo') {
      if (!s.undo || s.undo.by !== i || now > s.undo.until) return { error: 'This can no longer be undone.' };
      const old = s.undo.state,
        today = s.run;
      Object.assign(s, old, {
        undo: null,
        handler: i,
        turn: i,
        phase: 'handling',
        asked: false,
        texts: [],
        next: now + t.updateAfter * MIN
      });
      resolve(s, now, 'reopened', who, out, i);
      out.messages.push(toUser(s, 'reopened', { who }));
      out.cancel = [{ run: old.run, all: true }, { run: today }];
      out.events.push(`${who} undid the all clear`);
      return out;
    }
    if (!isLive(s) || !s.told.includes(i)) return { error: 'This alert has ended.' };
    if (!s.opened.includes(i)) s.opened.push(i);
    if (action === 'handle') {
      if (s.phase === 'handling' && s.handler !== i)
        return { error: `${s.contacts[s.handler].name} is already handling this.` };
      const fresh = s.phase !== 'handling';
      Object.assign(s, {
        phase: 'handling',
        handler: i,
        turn: i,
        asked: false,
        cant: s.cant.filter(x => x !== i),
        texts: [],
        next: now + t.updateAfter * MIN
      });
      if (fresh) {
        resolve(s, now, 'handling', who, out, i);
        out.messages.push(toUser(s, 'handling', { who }));
      }
      out.events.push(fresh ? `${who} is handling it` : `${who} is still checking`);
    } else if (action === 'news') {
      if (s.phase !== 'handling' || s.handler !== i) return { error: 'Choose "I\'m handling it" first.' };
      if (!UPDATES.includes(news)) return { error: 'Choose an update.' };
      Object.assign(s, { asked: false, texts: [], next: now + t.updateAfter * MIN });
      s.told.filter(x => x !== i).forEach(x => out.messages.push(toContact(s, x, 'news', { who, news }, reach(s, x))));
      out.messages.push(toUser(s, 'news', { who, news }));
      out.events.push(`${who}: ${news}`);
    } else if (action === 'cant') {
      if (s.phase === 'handling' && s.handler !== i) return { error: 'Someone else is handling this.' };
      if (s.cant.includes(i)) return { events: [] };
      s.cant.push(i);
      s.texts = s.texts.filter(x => x.i !== i);
      out.events.push(`${who} can't help`);
      if (s.cant.length === s.contacts.length) {
        Object.assign(s, { phase: 'alert', handler: -1, next: now + t.nextContactAfter * MIN });
        out.events.push('Nobody can help yet. Trying everyone again soon');
      } else if (s.turn === i) alertNext(s, now, out);
    } else if (action === 'safe') {
      const keep = structuredClone(Object.fromEntries(ALERT.map(k => [k, s[k]])));
      resolve(s, now, 'clearBy', who, out, i);
      out.messages.push(toUser(s, 'clearBy', { who }));
      out.cancel = { run: s.run };
      out.events.push(`${who} said you are safe`);
      settle(s, now);
      s.undo = { by: i, until: now + 30 * MIN, state: keep };
    } else return { error: 'Unknown action.' };
    return out;
  }
};
