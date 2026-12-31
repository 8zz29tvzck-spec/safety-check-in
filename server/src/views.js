// What each screen is sent.
import { can } from './allowed.js';
import { DAY, MIN, Problem } from './http.js';
import { invitesOf } from './invites.js';
import { getMeta } from './meta.js';
import { allClear, messagesOf } from './outbox.js';
import { eventsOf, load, stuckSince, watchedBy } from './people.js';
import { phonesOf } from './phones.js';
import { EARLY, TIMING, UPDATES, describe, describeTo, isLive, nextDue } from './rules.js';
import { linkFor } from './secrets.js';
import { MOST_CONTACTS, planFor, running, trackOf } from './tracks.js';
import { readDetails } from './vault.js';

const SHOWN = ['phase', 'due', 'base', 'alertAt', 'pausedUntil', 'quick', 'sos'];
const showTrack = (s, t) => ({
  ...Object.fromEntries(SHOWN.map(k => [k, t[k]])),
  ...describe({ ...t, contacts: s.contacts }),
  moved: t.base !== t.due,
  first: s.contacts[0]?.name || ''
});
// Someone this person is a contact for.
async function watching(env, { id: owner, name, failed, state: s, contact }, id, now) {
  const t = [s, s.side].find(x => x && isLive(x) && x.told.includes(contact.id));
  return {
    id: owner,
    name,
    stuck: stuckSince({ failed }, now),
    alert: t ? await linkFor(env, owner, contact.id, t.run) : '',
    test: !!t?.quick,
    paused: s.phase === 'paused' ? s.pausedUntil : 0,
    off: s.phase === 'off',
    asked: s.ask?.person === id && now - s.ask.at < 60 * MIN ? s.ask.at : 0,
    noAsks: !!s.noAsks
  };
}
export async function homeView(env, me, now) {
  const id = me.person;
  const [row, last, events, messages, watched, invites, { devices, reachable, linked }] = await Promise.all([
    load(env, id),
    getMeta(env, 'last_run'),
    eventsOf(env, id),
    messagesOf(env, id),
    watchedBy(env, id),
    invitesOf(env, id, now),
    phonesOf(env, me)
  ]);
  const s = row.state,
    { plan, more, lost = false, ...mine } = await readDetails(env, row),
    timing = TIMING.normal,
    nameOf = p => s.contacts.find(c => c.user === p)?.name || 'a contact';
  return {
    now,
    id,
    lastRun: +last || 0,
    stuck: stuckSince(row, now),
    detailsLost: lost,
    phones: reachable.has(id) ? 1 : 0,
    linked,
    devices,
    name: s.name,
    tz: s.tz,
    last: s.last,
    watching: await Promise.all(watched.map(p => watching(env, p, id, now))),
    noAsks: s.noAsks,
    helpAll: s.helpAll,
    ask: s.ask,
    most: MOST_CONTACTS,
    contacts: s.contacts.map(c => (c.user ? { ...c, ready: reachable.has(c.user) } : c)),
    invites,
    plan: {
      time: s.time,
      grace: s.grace,
      every: s.every,
      days: s.days,
      quiet: s.quiet,
      method: s.method
    },
    timing: {
      remindBefore: timing.remindBefore,
      lastWarningBefore: timing.lastWarningBefore,
      textAfter: timing.textAfter,
      nextContactAfter: timing.nextContactAfter,
      early: EARLY
    },
    can: can(s, now),
    main: { ...showTrack(s, s), nextDue: s.phase === 'paused' ? nextDue(s.time, s.tz, s.pausedUntil, s) : s.due },
    timer: running(s) ? { ...showTrack(s, s.side), plan: plan || '', more: more || '' } : null,
    details: mine,
    events,
    messages: messages.map(({ person, ...m }) =>
      person === id ? m : { ...m, title: `To ${nameOf(person)}: ${m.title}`, link: '/' }
    )
  };
}

// link: { owner, contact, run }, from readLink.
export async function contactView(env, { owner, contact, run }, now) {
  const row = await load(env, owner);
  if (!row) throw new Problem('This alert has ended.', 404);
  const s = row.state,
    t = trackOf(s, run),
    me = s.contacts.find(c => c.id === contact),
    { live = false, canUndo = false, handling, cant } = t ? describeTo(t, run, contact, now) : {};
  const out = {
    now,
    name: s.name,
    you: me?.name || '',
    live,
    zone: s.tz,
    canUndo,
    pausedUntil: s.phase === 'paused' && s.run === run ? s.pausedUntil : 0
  };
  if (!live) {
    // Left out after a day, or if they have missed something since, so an old link never says they are safe now.
    const missed = [s, s.side].some(x => x && (isLive(x) || ['late', 'last'].includes(x.phase))),
      clear = missed ? null : await allClear(env, owner, run);
    return clear && now - clear.at < DAY ? { ...out, clear } : out;
  }
  // Private details are sent only while this contact has an active alert.
  const d = await readDetails(env, row),
    plan = planFor(s, run);
  return {
    ...out,
    test: !!t.quick,
    pretend: !me.user,
    sos: t.sos,
    timer: !!t.timer,
    dueAt: t.due,
    updates: UPDATES,
    last: s.last,
    seen: row.seen,
    handling,
    cant,
    phone: d.phone || '',
    addr: d.addr || '',
    med: d.med || '',
    access: d.access || '',
    care: d.care || '',
    note: d.note || null,
    plan: (plan && d.plan) || '',
    more: (plan && d.more) || '',
    planEnds: plan?.ends || 0
  };
}
