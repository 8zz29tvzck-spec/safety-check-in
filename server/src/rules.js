// When each step happens, in minutes. Change timings here.
// textAfter: how long a contact who has the app gets to open the notification before we pay for a text.
export const TIMING = {
  normal: { remindBefore: 10, lastWarningBefore: 5, textAfter: 2, nextContactAfter: 5, updateAfter: 30, updateGrace: 10, repeatFor: 120, slowRepeat: 60, minimumWarning: 5 },
  // The quick test runs the same steps in about seven minutes.
  quick: { remindBefore: 1, grace: 3, lastWarningBefore: 1, textAfter: 1, nextContactAfter: 2, updateAfter: 3, updateGrace: 2, repeatFor: 6, slowRepeat: 60, minimumWarning: 1 }
};

// What each message says. Change wording here.
export const WORDS = {
  reminder: p => ['Check-in due soon', `Check in by ${p.dueText}.`],
  alarm: p => ['Are you OK?', `You missed your ${p.dueText} check-in. Check in now, or we will alert ${p.first} at ${p.alertText}.`],
  last: p => ['Last warning', `We will alert ${p.first} at ${p.alertText}. Check in now if you are OK.`],
  alert: p => [`${p.name} missed a check-in`, `Due ${p.dueText}, no answer. Open to see what to do.`],
  sos: p => [`${p.name} needs help`, `${p.name} asked for help at ${p.dueText}. Open to see what to do.`],
  again: p => [`Still no answer from ${p.name}`, 'Nobody has taken this on yet. Open to respond.'],
  handling: p => [`${p.who} is handling it`, `${p.who} is trying to reach ${p.name}.`],
  update: p => [`Any news about ${p.name}?`, 'Open to give an update, or we will alert the next contact.'],
  clear: p => ['All clear', `${p.name} has checked in and is safe.`],
  clearBy: p => ['All clear', `${p.who} has confirmed ${p.name} is safe.`],
  reopened: p => ['Alert active again', `The all clear for ${p.name} was a mistake. Open to respond.`]
};

const MIN = 60000;

function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = Object.fromEntries(f.formatToParts(ms).map(x => [x.type, x.value]));
  return [+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second];
}
const asUTC = p => Date.UTC(...p);

// The instant a wall-clock time happens in a time zone. A time skipped by daylight saving moves later by the skipped amount.
export function localToUTC(y, mo, d, h, mi, tz) {
  const want = Date.UTC(y, mo, d, h, mi, 0), off = t => asUTC(parts(t, tz)) - Math.floor(t / 1000) * 1000;
  const a = want - off(want - 864e5), b = want - off(want + 864e5);
  const fits = [Math.min(a, b), Math.max(a, b)].filter(t => t + off(t) === want);
  return fits.length ? fits[0] : a;
}
export function nextDue(time, tz, after) {
  const [h, mi] = time.split(':').map(Number), [y, mo, d] = parts(after, tz);
  for (let i = 0; i < 4; i++) {
    const day = new Date(Date.UTC(y, mo, d + i)), t = localToUTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, mi, tz);
    if (t > after) return t;
  }
  throw new Error('No next check-in found');
}
export const clockText = (ms, tz) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(ms).replace(/\u202f/g, ' ');

export const isLive = s => s.phase === 'alert' || s.phase === 'handling';
const timing = s => ({ ...TIMING[s.quick ? 'quick' : 'normal'], ...(s.quick ? {} : { grace: s.grace }) });

function talk(s, kind, extra = {}) {
  const [title, body] = WORDS[kind]({ name: s.name, first: s.contacts[0].name, dueText: clockText(s.due, s.tz), alertText: clockText(s.alertAt || s.due, s.tz), ...extra });
  return { title, body };
}
// Each message has its own number, kept in the saved state. A step that runs twice gives the same number, so it is stored and sent once.
const number = s => s.seq = (s.seq || 0) + 1;
const toUser = (s, kind) => ({ id: number(s), to: 'user', kind, ...talk(s, kind) });
const toContact = (s, i, kind, extra, by = 'app') => ({ id: number(s), to: 'contact', contact: i, run: s.run, kind, by, ...talk(s, kind, extra) });

// Contacts with the app get a free notification. Those without it, or who haven't opened one yet, get a text.
const reach = (s, i) => s.contacts[i].app && (!s.told.includes(i) || s.opened.includes(i)) ? 'app' : 'text';
// Asks a contact to act. A text follows if the notification isn't opened in time.
function ask(s, i, kind, now, out) {
  const by = reach(s, i);
  s.texts = s.texts.filter(t => t.i !== i);
  if (by === 'app') s.texts.push({ i, kind, at: now + timing(s).textAfter * MIN });
  out.messages.push(toContact(s, i, kind, {}, by));
  return by;
}
export const nextAt = s => Math.min(s.next, ...s.texts.map(t => t.at));
export function open(s, i) { s.texts = s.texts.filter(t => t.i !== i); if (!s.opened.includes(i)) s.opened.push(i); return { events: [`${s.contacts[i].name} opened the alert`] }; }
export const unopened = (s, i) => !s.opened.includes(i) || s.texts.some(t => t.i === i);

function schedule(s, after) {
  const due = nextDue(s.time, s.tz, after);
  Object.assign(s, { phase: 'wait', due, next: due - TIMING.normal.remindBefore * MIN, quick: false, sos: false, turn: -1, told: [], opened: [], texts: [], cant: [], alertedAt: 0, alertAt: 0, undo: null, handler: -1 });
  s.run = s.runs = (s.runs || 0) + 1;
}

function alertNext(s, now, out) {
  const t = timing(s), n = s.contacts.length;
  if (s.cant.length === n) s.cant = [];
  let i = (s.turn + 1) % n;
  while (s.cant.includes(i)) i = (i + 1) % n;
  const again = s.told.includes(i);
  s.alertedAt ||= now;
  Object.assign(s, { phase: 'alert', turn: i, handler: -1, next: now + (now - s.alertedAt >= t.repeatFor * MIN ? t.slowRepeat : t.nextContactAfter) * MIN });
  const by = ask(s, i, again ? 'again' : s.sos ? 'sos' : 'alert', now, out);
  if (!again) s.told.push(i);
  out.events.push(`${s.contacts[i].name} alerted${again ? ' again' : ''} by ${by === 'app' ? 'notification' : 'text'}`);
}

// Runs every step that is due. Late steps keep a warning gap, so a server delay never skips straight to alerting contacts.
export function advance(state, now) {
  const s = structuredClone(state), out = { messages: [], events: [] };
  for (const t of s.texts.filter(t => t.at <= now)) {
    out.messages.push(toContact(s, t.i, t.kind, {}, 'text'));
    out.events.push(`${s.contacts[t.i].name} sent a text, because the notification was not opened`);
  }
  s.texts = s.texts.filter(t => t.at > now);
  for (let i = 0; i < 6 && s.next && s.next <= now; i++) {
    const t = timing(s), gap = planned => Math.max(planned, now + t.minimumWarning * MIN);
    const end = s.due + t.grace * MIN;
    if (s.phase === 'paused') { schedule(s, now); s.pausedUntil = 0; out.events.push('Check-ins resumed'); }
    else if (s.phase === 'wait') {
      if (now >= s.due) { s.phase = 'reminded'; s.next = s.due; continue; }
      s.phase = 'reminded'; s.next = s.due; out.messages.push(toUser(s, 'reminder')); out.events.push('Reminder sent');
    } else if (s.phase === 'reminded') {
      const lastAt = end - t.lastWarningBefore * MIN;
      s.phase = 'late'; s.next = now > s.due + 2 * MIN ? gap(lastAt) : lastAt;
      s.alertAt = Math.max(end, s.next + t.lastWarningBefore * MIN);
      out.messages.push(toUser(s, 'alarm')); out.events.push('Missed check-in');
    } else if (s.phase === 'late') {
      s.phase = 'last'; s.next = s.alertAt = Math.max(s.alertAt, now + (now > s.next + 2 * MIN ? t.minimumWarning : 0) * MIN);
      out.messages.push(toUser(s, 'last')); out.events.push('Last warning sent');
    } else if (s.phase === 'last') alertNext(s, now, out);
    else if (s.phase === 'alert') alertNext(s, now, out);
    else if (s.phase === 'handling') {
      if (!s.asked) { s.asked = true; s.next = now + t.updateGrace * MIN; ask(s, s.handler, 'update', now, out); out.events.push(`${s.contacts[s.handler].name} asked for an update`); }
      else { s.turn = s.handler; alertNext(s, now, out); }
    } else break;
    if (s.next > now) break;
  }
  return { state: s, ...out };
}

function resolve(s, now, kind, who, out, skip = -1) {
  s.told.filter(i => i !== skip).forEach(i => out.messages.push(toContact(s, i, kind, { who }, reach(s, i))));
}

export const actions = {
  start(s, now) { schedule(s, now); return { events: ['Check-ins started'] }; },
  checkIn(s, now) {
    const out = { messages: [], events: [], cancel: true }, live = isLive(s), quick = s.quick;
    s.last = now;
    if (s.phase === 'wait' && !quick) return { events: ['Checked in early'] };
    if (s.phase === 'paused') { s.pausedUntil = 0; schedule(s, now); return { ...out, events: ['Checked in and resumed'] }; }
    if (live) resolve(s, now, 'clear', '', out);
    out.events.push(live ? 'Checked in late. Contacts told you are safe' : quick ? 'Checked in. Quick test ended' : 'Checked in');
    const after = quick || s.sos ? now : Math.max(now, s.due);
    schedule(s, after);
    return out;
  },
  quickTest(s, now) {
    if (!['wait', 'paused'].includes(s.phase) || s.quick) return { error: 'Check in first, then start a quick test.' };
    const t = TIMING.quick;
    schedule(s, now);
    Object.assign(s, { quick: true, due: now + 2 * MIN, next: now + (2 - t.remindBefore) * MIN });
    return { events: ['Quick test started'], cancel: true };
  },
  sos(s, now) {
    if (isLive(s)) return { error: 'Your contacts have already been alerted.' };
    const out = { messages: [], events: ['You asked for help'], cancel: true };
    schedule(s, now); Object.assign(s, { sos: true, due: now });
    alertNext(s, now, out);
    return out;
  },
  pause(s, now, { hours }) {
    if (isLive(s)) return { error: 'An alert is active. Check in first.' };
    const h = Math.min(168, Math.max(1, Math.round(+hours || 24)));
    schedule(s, now); Object.assign(s, { phase: 'paused', pausedUntil: now + h * 60 * MIN, next: now + h * 60 * MIN });
    return { events: [`Paused for ${h} hours`], cancel: true };
  },
  resume(s, now) { if (s.phase !== 'paused') return { error: 'Check-ins are not paused.' }; s.pausedUntil = 0; schedule(s, now); return { events: ['Check-ins resumed'] }; },
  settings(s, now, { time, grace }) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '') || ![15, 30, 60].includes(+grace)) return { error: 'Choose a time and a response time.' };
    if (!['wait', 'paused'].includes(s.phase) || s.quick) return { error: 'Check in first, then change your settings.' };
    s.time = time; s.grace = +grace;
    if (s.phase === 'wait') schedule(s, now);
    return { events: ['Settings changed'], cancel: true };
  },
  contact(s, now, { i, action }) {
    const out = { messages: [], events: [] }, who = s.contacts[i].name, t = timing(s);
    if (action === 'undo') {
      if (!s.undo || s.undo.by !== i || now > s.undo.until) return { error: 'This can no longer be undone.' };
      const old = s.undo.state, { seq, runs } = s; Object.keys(s).forEach(k => { delete s[k]; }); Object.assign(s, old, { seq, runs, handler: i, turn: i, phase: 'handling', asked: false, texts: [], next: now + t.updateAfter * MIN });
      resolve(s, now, 'reopened', who, out, i); out.cancel = 'all'; out.events.push(`${who} undid the all clear`);
      return out;
    }
    if (!isLive(s) || !s.told.includes(i)) return { error: 'This alert has ended.' };
    if (!s.opened.includes(i)) s.opened.push(i);
    if (action === 'handle') {
      if (s.phase === 'handling' && s.handler !== i) return { error: `${s.contacts[s.handler].name} is already handling this.` };
      const fresh = s.phase !== 'handling';
      Object.assign(s, { phase: 'handling', handler: i, turn: i, asked: false, cant: s.cant.filter(x => x !== i), texts: [], next: now + t.updateAfter * MIN });
      if (fresh) resolve(s, now, 'handling', who, out, i);
      out.events.push(fresh ? `${who} is handling it` : `${who} is still checking`);
    } else if (action === 'cant') {
      if (s.phase === 'handling' && s.handler !== i) return { error: 'Someone else is handling this.' };
      if (s.cant.includes(i)) return { events: [] };
      s.cant.push(i); s.texts = s.texts.filter(x => x.i !== i); out.events.push(`${who} can't help`);
      if (s.cant.length === s.contacts.length) { Object.assign(s, { phase: 'alert', handler: -1, next: now + t.nextContactAfter * MIN }); out.events.push('Nobody can help yet. Trying everyone again soon'); }
      else if (s.turn === i) alertNext(s, now, out);
    } else if (action === 'safe') {
      const keep = structuredClone({ ...s, undo: null }); resolve(s, now, 'clearBy', who, out, i); out.cancel = true;
      out.events.push(`${who} said you are safe`);
      schedule(s, s.quick || s.sos ? now : Math.max(now, s.due));
      s.undo = { by: i, until: now + 30 * MIN, state: keep };
    } else return { error: 'Unknown action.' };
    return out;
  }
};
