// One person, their contacts and a clock, for testing the rules without a server.
// It starts the way a real account does, and keeps only what a person or contact could notice: messages, what is on, and what is refused.
import assert from 'node:assert/strict';
import { actions as contactActions, clockText, open } from '../../src/rules.js';
import { actions, advanceAll, anyLive, between, blank, nextStep, onRun, running } from '../../src/tracks.js';

export const MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
export const START = Date.parse('2026-12-27T10:00:00Z'); // 9 pm in Sydney
export const ZONE = 'Australia/Sydney';

export class Person {
  // contacts: names of people with the app, or { name } for a pretend contact without it.
  constructor({ contacts = ['Mia', 'Sam'], at = START, tz = ZONE, name = 'Alex', on = true, ...plan } = {}) {
    this.now = at;
    this.s = blank(name, tz);
    this.sent = [];
    this.history = [];
    contacts.forEach((c, i) =>
      typeof c === 'string' ? this.joins(c, i + 2) : this.act('contacts', { list: [...this.s.contacts, c] })
    );
    if (on) this.act('begin', { time: '09:00', grace: 30, ...plan });
  }
  // What the server does with each result: a step that is refused changes nothing.
  #run(step) {
    const s = structuredClone(this.s),
      out = step(s);
    if (!out || out.error) return out;
    this.s = out.state || s;
    for (const c of [].concat(out.cancel || []))
      for (const m of this.sent)
        if (m.run === c.run && (c.all || !['clear', 'clearBy'].includes(m.kind))) m.stopped = true;
    const sent = (out.messages || []).map(m => ({ ...m, at: this.now, to: m.to === 'user' ? 'Alex' : m.who }));
    this.sent.push(...sent);
    this.history.push(...(out.events || []));
    return { ...out, sent };
  }
  try(name, extra = {}) {
    return this.#run(s =>
      s.phase === 'off' && !['begin', 'contacts', 'method', 'asks'].includes(name)
        ? { error: 'Turn on your check-ins first.' }
        : actions[name](s, this.now, extra)
    );
  }
  act(name, extra) {
    const out = this.try(name, extra);
    assert.ok(!out.error, `${name} was refused: ${out.error}`);
    return out.sent;
  }
  refused(name, extra) {
    const out = this.try(name, extra);
    assert.ok(out.error, `${name} was allowed`);
    return out.error;
  }
  // What a contact taps in the newest alert they were sent, or an older one.
  tryAs(who, action, { news, link = this.linkOf(who) } = {}) {
    const i = this.s.contacts.findIndex(c => c.name === who);
    return this.#run(
      s =>
        onRun(s, link, t => contactActions.contact(t, this.now, { i, action, news })) || {
          error: 'This alert has ended.'
        }
    );
  }
  says(who, action, extra) {
    const out = this.tryAs(who, action, extra);
    assert.ok(!out.error, `${who} was refused: ${out.error}`);
    return out.sent;
  }
  cannot(who, action, extra) {
    const out = this.tryAs(who, action, extra);
    assert.ok(out.error, `${who} was allowed to say ${action}`);
    return out.error;
  }
  linkOf = who => this.sent.findLast(m => m.to === who && m.run)?.run ?? this.s.run;
  opens(who) {
    const i = this.s.contacts.findIndex(c => c.name === who);
    this.#run(s => onRun(s, this.linkOf(who), t => open(t, i)));
  }
  joins(name, person) {
    const out = this.#run(s => between.join(s, this.now, { person, name }));
    assert.ok(!out.error, out.error);
    this.sent = [];
  }
  // leave or ask, by a contact with their own account.
  between(what, who) {
    return this.#run(s => between[what](s, this.now, { person: s.contacts.find(c => c.name === who)?.user ?? 99 }));
  }
  // Moves the clock on, a minute at a time, saving only when a step is due, as the server does.
  until(t) {
    while (this.now + MIN <= t) {
      this.now += MIN;
      if (nextStep(this.s) <= this.now) this.#run(s => advanceAll(s, this.now));
    }
    return this;
  }
  pass(minutes) {
    return this.until(this.now + minutes * MIN);
  }
  // The server was down, and starts again after this long.
  outage(minutes) {
    this.now += (minutes - 1) * MIN;
    return this.pass(1);
  }
  get due() {
    return this.s.due;
  }
  get timer() {
    return running(this.s) ? this.s.side : null;
  }
  get alerting() {
    return anyLive(this.s);
  }
  // Messages as "minutes who kind", counted from a time.
  log(since, from = -Infinity) {
    return this.sent
      .filter(m => m.at >= from)
      .map(m => `${(m.at - since) / MIN} ${m.to} ${m.kind}${m.quick ? ' TEST' : ''}${m.by === 'text' ? ' text' : ''}`);
  }
}
// "who kind" for each message.
export const brief = sent =>
  sent.map(m => `${m.to} ${m.kind}${m.quick ? ' TEST' : ''}${m.by === 'text' ? ' text' : ''}`);
export const clock = (t, tz = ZONE) => clockText(t, tz);

// Every situation a person can be in, for tests that must hold in all of them.
export const SITUATIONS = {
  'check-ins off': () => new Person({ on: false }),
  waiting: () => new Person(),
  reminded: () => {
    const p = new Person();
    return p.until(p.due - 9 * MIN);
  },
  'missed a check-in': () => {
    const p = new Person();
    return p.until(p.due + 5 * MIN);
  },
  'last warning': () => {
    const p = new Person();
    return p.until(p.due + 26 * MIN);
  },
  alert: () => {
    const p = new Person();
    return p.until(p.due + 31 * MIN);
  },
  handled: () => {
    const p = SITUATIONS.alert();
    p.says('Mia', 'handle');
    return p;
  },
  'asked for help': () => {
    const p = new Person();
    p.act('sos');
    return p;
  },
  paused: () => {
    const p = new Person();
    p.act('pause', { hours: 24 });
    return p;
  },
  'quick test': () => {
    const p = new Person();
    p.act('quickTest');
    return p;
  },
  'quick test alert': () => SITUATIONS['quick test']().pass(6),
  'said safe by a contact': () => {
    const p = SITUATIONS.alert();
    p.says('Mia', 'safe');
    return p;
  },
  'timer running': () => {
    const p = new Person();
    p.act('startTimer', { minutes: 60 });
    return p;
  },
  'timer nearly over': () => SITUATIONS['timer running']().pass(51),
  'timer ran out': () => SITUATIONS['timer running']().pass(65),
  'timer alert': () => SITUATIONS['timer running']().pass(91),
  'timer alert, paused': () => {
    const p = new Person();
    p.act('pause', { hours: 24 });
    p.act('startTimer', { minutes: 60 });
    return p.pass(91);
  },
  'alert, timer running': () => {
    const p = new Person();
    p.until(p.due - 5 * MIN);
    p.act('startTimer', { minutes: 120 });
    return p.until(p.due + 31 * MIN);
  }
};
// A sensible request for every action, so only the situation can refuse it.
export const REQUESTS = {
  begin: { time: '09:00', grace: 30 },
  stop: {},
  checkIn: {},
  quickTest: {},
  sos: {},
  pause: { hours: 24 },
  resume: {},
  postpone: { minutes: 30 },
  settings: { time: '10:00', grace: 15 },
  contacts: { list: [{ name: 'Kim' }] },
  method: { method: 'pin' },
  asks: { on: false },
  startTimer: { minutes: 30 },
  endTimer: {},
  addTime: {}
};
