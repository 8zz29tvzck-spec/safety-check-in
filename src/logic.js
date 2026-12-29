import { Component as Base } from 'react';

export default class Component extends Base {
  constructor(props) {
    super(props);
    this.state = { ...this.fresh(), narrow: false, view: 'G', big: false, seen: 0, sound: false };
  }
  fresh() {
    return { a: 'welcome', phase: 'setup', mobile: '0491 570 006', sched: 'daily', time: '09:00', every: '12', grace: 15, method: 'tap', pin: '1234', pinErr: '', entry: '', pinBad: false, faceBad: false,
      addr: '14 Sample Street, Newtown NSW', med: 'Asthma', acc: 'Spare key at unit 4', care: 'Biscuit the cat, fed twice a day', trip: '', vault: [], item: null, itemErr: '', sure: false, sos: false, stage: '', rule: 30, hold: 0, proved: {}, openNote: '', letter: null, perm: { alarm: true, notes: true, place: true }, sent: false, order: ['Mia', 'Sam'], answer: { Mia: '', Sam: '' }, tested: false,
      paused: false, pauseFor: 24, tell: true, toldPause: false, ended: false, silent: false, edit: false, clock: 600, last: 542, covered: 0, dueAt: 0,
      left: 900, who: 'Mia', c: 'inbox', box: { Mia: [], Sam: [] }, rel: { Mia: 'Mia Taylor, sister', Sam: 'Sam Lee, friend' }, pname: '', prel: '', perErr: '', quiet: false, qFrom: '22:00', qTo: '07:00', upd: '', fam: null, usual: [], timerMore: '', keepTimer: false, low: false, lowTold: false, app: { Mia: true }, reach: 'text', appFirst: false, ownMsg: '', mailTo: '', mailAlt: '', mailErr: '', mailOpen: 'easy', mailKey: '', mailWho: '', mailCode: '', mailGot: '', mailKnown: false, mailSent: false, mailOff: '', told: [], turn: '', called: false, rang: false, undo: null, by: '', timer: null, timerFor: 60, timerPlan: '', moved: null, move: 60, want: '', askOk: true, ask: null, days: [0, 1, 2, 3, 4, 5, 6], note: null, draft: { kind: 'text', text: '', secs: 0, rec: false }, noteErr: '', played: '', sms: '', smsLast: '', doneMsg: '', log: [] };
  }
  load() {
    try {
      this.store = window.localStorage;
      const d = JSON.parse(this.store.getItem('check-in-prototype') || 'null');
      if (d && d.v === 1) this.setState({ ...this.fresh(), ...d.state, narrow: this.state.narrow });
      else this.setState({});
    } catch (e) { this.store = null; }
  }
  save() {
    if (!this.store) return;
    try {
      if (this.state.a === 'welcome') return this.store.removeItem('check-in-prototype');
      const { narrow, draft, entry, ...state } = this.state;
      this.store.setItem('check-in-prototype', JSON.stringify({ v: 1, state }));
    } catch (e) { this.store = null; }
  }
  componentDidMount() {
    this.load();
    this.size = () => { const n = window.innerWidth < 780; if (n !== this.state.narrow) this.setState({ narrow: n }); };
    this.size();
    window.addEventListener('resize', this.size);
    this.timer = setInterval(() => {
      const s = this.state;
      if (s.draft.rec) this.setState({ draft: { ...s.draft, secs: s.draft.secs + 1, rec: s.draft.secs < 29 } });
      if (s.sound && !s.silent && s.a === 'alarm') this.beep();
      if (s.phase !== 'grace' && s.phase !== 'text') return;
      if (s.left <= 1) this.alertNext(); else this.setState({ left: s.left - 1 });
    }, 1000);
  }
  componentDidUpdate(props, was) {
    if (was && was !== this.state) this.save();
    const f = this.state.fam, o = was && was.fam;
    if (f && o && f.k !== o.k && this.elA) { this.elA.scrollTop = 0; this.toHead(this.elA); }
    if (f && o && f.p !== o.p && this.elC) { this.elC.scrollTop = 0; this.toHead(this.elC); }
    if (was && was.a !== this.state.a && this.elA) this.elA.scrollTop = 0;
    if (was && was.a !== this.state.a) this.toHead(this.elA);
    if (was && was.c !== this.state.c) this.toHead(this.elC);
    if (was && (was.c !== this.state.c || was.who !== this.state.who) && this.elC) this.elC.scrollTop = 0;
  }
  componentWillUnmount() { clearInterval(this.timer); window.removeEventListener('resize', this.size); }
  beep() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const x = this.audio = this.audio || new Ctx();
    x.resume();
    [0, 0.25].forEach(at => {
      const o = x.createOscillator(), v = x.createGain(), t = x.currentTime + at;
      o.frequency.value = 880;
      v.gain.setValueAtTime(0.0001, t);
      v.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      v.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(v); v.connect(x.destination); o.start(t); o.stop(t + 0.2);
    });
  }
  count() { return Object.values(this.state.box).reduce((n, b) => n + b.length, 0); }
  toHead(el) {
    const on = document.activeElement;
    if (!el || (on && on !== document.body && !el.contains(on))) return;
    const h = el.querySelector('h2');
    if (h) h.focus({ preventScroll: true });
  }
  next(from) {
    const s = this.state, [h, m] = s.time.split(':').map(Number), step = s.sched === 'hours' ? +s.every * 60 : 1440;
    let t = h * 60 + m - 1440;
    const off = x => s.sched === 'daily' && !s.days.includes(this.weekday(x));
    for (let i = 0; i < 400 && (t <= from || off(t) || (i < 200 && this.isQuiet(t))); i++) t += step;
    return t;
  }
  get dayNames() { return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']; }
  isQuiet(t) {
    const s = this.state, at = x => { const [h, m] = x.split(':').map(Number); return h * 60 + m; }, n = ((t % 1440) + 1440) % 1440, a = at(s.qFrom), b = at(s.qTo);
    return s.sched === 'hours' && s.quiet && (a < b ? n >= a && n < b : a > b && (n >= a || n < b));
  }
  weekday(t) { return ((Math.floor(t / 1440) % 7) + 7) % 7; }
  dueBase() { const s = this.state; return s.moved && s.moved.to > s.clock && s.moved.from > s.covered ? s.moved.from : this.next(Math.max(s.clock, s.covered)); }
  due() { const s = this.state, d = this.daily(); return s.timer && s.timer.at < d ? s.timer.at : d; }
  timed() { const s = this.state; return !!s.timer && s.phase !== 'idle' && s.dueAt === s.timer.at; }
  daily() { const s = this.state, b = this.dueBase(); return s.moved && s.moved.from === b ? s.moved.to : b; }
  clockText(t) { const m = ((t % 1440) + 1440) % 1440, h = Math.floor(m / 60); return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + '\u00a0' + (h < 12 ? 'am' : 'pm'); }
  when(t) {
    const d = Math.floor(t / 1440) - Math.floor(this.state.clock / 1440);
    const day = d === 0 ? (((t % 1440) + 1440) % 1440 >= 1080 ? 'Tonight' : 'Today') : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : d > 0 && d < 7 ? this.dayNames[this.weekday(t)] : d > 0 ? 'In ' + d + ' days' : -d + ' days ago';
    return day + ', ' + this.clockText(t);
  }
  low(t) { return /^(To|Yes|In )/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
  ago(m) { return m > 0 ? this.span(m) + ' ago' : 'just now'; }
  span(m) { const h = Math.floor(m / 60), r = m % 60, p = (n, w) => n + ' ' + w + (n === 1 ? '' : 's'); return [h && p(h, 'hour'), (r || !h) && p(r, 'minute')].filter(Boolean).join(' '); }
  samples() {
    return [{ id: 1, kind: 'file', name: 'Biscuit care plan.pdf', size: 180000, to: ['Mia', 'Sam'], rule: 'alert' }, { id: 2, kind: 'file', name: 'Insurance and bills.pdf', size: 1200000, to: ['Mia'], rule: 30 },
      { id: 4, kind: 'file', name: 'Documents for a reporter.pdf', size: 3400000, to: [], mail: [{ to: 'reporter@news.example', alt: '', open: 'easy' }], rule: 90 }, { id: 3, kind: 'note', name: 'A letter for Sam', body: 'Sam, the camping gear is yours. Thank you for every trip.', to: ['Sam'], rule: 30 }];
  }
  rules() { return [...new Set(this.state.vault.map(v => v.rule).filter(x => x !== 'alert'))].sort((a, b) => a - b); }
  fileSize(b) { return b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1000)) + ' KB'; }
  secs(n) { return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }
  daysText() { const d = [...this.state.days].sort().join(''); return d === '0123456' ? 'Every day' : d === '01234' ? 'Weekdays' : d === '56' ? 'Weekends' : [...d].map(i => this.dayNames[i].slice(0, 3)).join(', '); }
  and(l) { return l.length > 2 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l.join(' and '); }
  days(n) { return n + ' day' + (n === 1 ? '' : 's'); }
  mails(v) { return v.mail || []; }
  whoGets(v) { return this.and([...v.to, ...this.mails(v).map(m => m.to)]); }
  silent(rule) {
    const s = this.state, list = s.vault.some(v => v.rule === rule && v.to.length) ? this.ready() : [];
    this.setState({ phase: 'silent', stage: 'warn', rule, a: 'silence', c: 'inbox', entry: '', clock: s.last + (rule - 2) * 1440, hold: 0, mailSent: false, mailOff: '',
      box: this.post(s.box, list, { t: 'Alex has not checked in for ' + this.days(rule - 2) + '. In 2 days we will release the files and messages Alex left. Have you heard from Alex?', link: 'Tell us', go: 'hold', hot: true }) });
  }
  release() {
    const s = this.state, items = s.vault.filter(v => v.rule === s.rule), box = { ...s.box };
    s.order.forEach(n => { if (items.some(v => v.to.includes(n))) box[n] = [...box[n], { t: 'Alex Taylor left something for you.', link: 'Open it', go: 'release', hot: true }]; });
    const got = s.order.filter(n => items.some(v => v.to.includes(n)));
    this.setState({ stage: 'released', c: 'inbox', mailSent: s.mailSent || items.some(v => this.mails(v).length), view: s.narrow && !got.length ? 'C' : s.view, who: got.includes(s.who) || !got.length ? s.who : got[0], ...(got.length ? {} : { c: 'email' }), clock: s.last + (s.rule + s.hold) * 1440, box, log: this.addLog('Files released', 'After ' + this.days(s.rule)) });
  }
  guard() { return this.live() || this.state.phase === 'silent'; }
  live() { return ['alert', 'handling', 'nudge'].includes(this.state.phase); }
  ready() { return this.state.order.filter(n => this.state.answer[n] === 'yes'); }
  textNow() {
    const s = this.state;
    this.setState({ reach: 'text', clock: s.clock + 2, c: 'inbox', box: this.post(s.box, [s.turn], { t: (s.sos ? 'Alex has asked for help.' : 'Alex missed a check-in and has not responded.') + ' Please open the alert or reply 1 or 2.', link: 'Open the alert', go: 'alert', hot: true }) });
  }
  post(box, names, msg) { const b = { ...box }; names.forEach(n => { b[n] = [...b[n], msg]; }); return b; }
  addLog(a, b) { return [{ a, b, at: this.state.clock }, ...this.state.log].slice(0, 40); }
  alertNext() {
    const s = this.state, list = this.ready();
    if (!list.length) return;
    const next = list[(list.indexOf(s.turn) + 1) % list.length];
    const again = s.told.includes(next), first = !s.told.length, app = !!s.app[next] && !again;
    this.setState({ phase: 'alert', a: 'late', turn: next, who: next, c: 'inbox', called: false, rang: false, silent: true, entry: '', undo: null,
      clock: first ? (s.sos ? s.clock : s.dueAt + s.grace) : s.clock + (s.phase === 'nudge' ? 10 : s.reach === 'text' && s.appFirst ? 3 : 5), reach: app ? 'app' : 'text', appFirst: app,
      told: again ? s.told : [...s.told, next], openNote: '', upd: '', log: first ? this.addLog(s.sos ? 'Asked for help' : 'Missed check-in', 'Contacts alerted') : s.log,
      box: this.post(s.box, [next], { t: (again ? 'Still no answer from Alex. ' : '') + (s.sos ? 'Alex has asked for help.' : 'Alex missed a check-in and has not responded.') + (app ? '' : ' Please open the alert or reply 1 or 2.'), via: app ? 'app' : '', link: 'Open the alert', go: 'alert', hot: true }) });
  }
  clear(by) {
    const s = this.state;
    this.setState({ phase: 'clear', c: by ? 'cleared' : 'inbox', by, turn: '', a: by ? 'home' : 'done', entry: '', covered: this.timed() ? s.covered : Math.max(s.covered, s.dueAt), timer: this.timed() ? null : s.timer, last: by ? s.last : s.clock, note: by ? s.note : null, ask: null, ended: s.sched === 'once' && !s.sos,
      doneMsg: 'We told everyone who was alerted that you are safe.',
      undo: by ? { phase: s.phase, a: 'late', turn: s.turn, told: s.told, log: s.log, ended: false, covered: s.covered, timer: s.timer } : null,
      log: this.addLog('All clear', by ? 'Marked safe by ' + by : 'You checked in late'),
      box: this.post(by ? s.box : this.answerAsk(s.box, s.told), s.told, { t: by ? 'All clear. ' + by + ' has confirmed Alex is safe.' : 'All clear. Alex has checked in and is safe. Thank you.' }) });
  }
  undoClear() {
    const s = this.state, u = s.undo;
    if (!u) return;
    this.setState({ ...u, undo: null, by: '', c: 'alert', box: this.post(s.box, u.told, { t: 'The all clear was a mistake. The alert for Alex is active again.', link: 'Open the alert', go: 'alert', hot: true }) });
  }
  success() {
    const s = this.state;
    if (s.want) return this.apply(s.want);
    if (s.phase !== 'silent' && !this.live() && this.timed()) return this.apply('timer');
    if (this.live()) return this.clear('');
    if (s.phase === 'silent') {
      const gone = s.stage === 'released', list = this.ready();
      return this.setState({ phase: 'idle', stage: '', note: null, a: 'done', c: 'inbox', entry: '', last: s.clock, covered: s.clock, log: this.addLog('Checked in', s.clock), proved: {},
        doneMsg: gone ? 'We have turned off the links, but anything already opened cannot be taken back.' : 'Nothing was released, and your contacts know you are safe.',
        box: this.post(s.box, list, { t: 'Alex has checked in and is safe.' + (gone ? ' The links to Alex\'s files have been turned off.' : ' Nothing will be released.') }) });
    }
    const once = s.sched === 'once', early = s.phase === 'idle', done = early && !once ? s.covered : early ? this.due() : s.dueAt;
    this.setState({ phase: 'idle', a: 'done', entry: '', ended: once, last: s.clock, covered: done, note: null, ask: null, box: this.answerAsk(s.box, []), log: this.addLog('Checked in', s.clock),
      doneMsg: once ? 'Your timer has finished. Nobody was alerted.' : early && s.timer ? 'Your timer is still running until ' + this.clockText(s.timer.at) + '.' : 'Your next check-in is ' + (early ? 'still ' : '') + this.low(this.when(early ? this.due() : this.next(Math.max(done, s.clock)))) + '.' });
  }
  answerAsk(box, skip) {
    const s = this.state;
    return s.ask && !skip.includes(s.ask) ? this.post(box, [s.ask], { t: 'Alex has checked in and is OK.' }) : box;
  }
  confirmThen(want) {
    const s = this.state;
    if (s.method === 'tap') return this.apply(want);
    this.setState({ want, a: s.method, entry: '', pinBad: false, faceBad: false });
  }
  apply(want) {
    const s = this.state;
    if (want === 'timer') return this.setState({ want: '', entry: '', phase: 'idle', a: 'done', timer: null, ask: null, note: null, last: s.clock, log: this.addLog('Timer ended', s.clock), box: this.answerAsk(s.box, []), doneMsg: 'Your timer has ended. Your next check-in is ' + this.low(this.when(this.daily())) + '.' });
    if (want === 'pause') return this.setState({ want: '', entry: '', paused: true, a: 'home', phase: 'idle', toldPause: s.tell, log: this.addLog('Paused', s.tell ? 'Contacts told' : 'Contacts not told'), box: s.tell ? this.post(s.box, this.ready(), { t: 'Alex has paused safety check\u2011ins. They resume ' + this.low(this.when(s.clock + s.pauseFor * 60)) + '. You will not get alerts before then.' }) : s.box });
    const from = this.dueBase();
    this.setState({ want: '', entry: '', a: 'home', phase: 'idle', moved: { from, to: from + s.move }, log: this.addLog('Check-in moved', from + s.move) });
  }
  famAlert(why, clock) {
    const f = { ...this.state.fam, clock: clock || this.state.fam.clock };
    this.setState({ fam: { ...f, phase: why, k: why === 'help' ? 'told' : 'prompt', p: 'alert', at: f.clock, called: false, nan: '', log: [{ a: why === 'help' ? 'Ruby asked for help' : 'Missed check-in', b: this.clockText(f.clock) }, ...f.log] } });
  }
  famSkip() {
    const f = this.state.fam, put = o => this.setState({ fam: { ...f, ...o } });
    if (f.phase === 'wait') return put({ phase: 'prompt', k: 'prompt', clock: f.due });
    if (f.phase === 'prompt') return this.famAlert('missed', f.due + 5);
    if (f.phase === 'safe') return this.jump('family');
    if (!f.nan) return put({ nan: 'auto', clock: f.clock + 5, log: [{ a: 'Nan alerted', b: this.clockText(f.clock + 5) }, ...f.log] });
  }
  famVals() {
    const f = this.state.fam;
    if (!f) return { due: '', times: [], log: [], facts: [] };
    const put = o => () => this.setState({ fam: { ...f, ...o } }), T = t => this.clockText(t), hot = f.phase === 'missed' || f.phase === 'help';
    const note = (a, o) => put({ ...o, log: [{ a, b: T(f.clock) }, ...f.log] }), alarm = f.phase === 'help' ? 'told' : f.phase === 'wait' ? 'home' : 'prompt';
    return {
      due: T(f.due), canLate: !f.late && ['wait', 'prompt'].includes(f.phase), wasLate: f.late, late: note('Running 15 minutes late', { late: true, due: f.due + 15, phase: 'wait', k: 'home' }),
      promptText: hot ? 'We have told Mum. Tap when you are home, or call her.' : 'If you don\'t answer in 5 minutes, we will tell Mum.',
      goHelp: put({ k: 'ask' }), help: () => this.famAlert('help'), see: put({ k: 'see' }), kidBack: put({ k: alarm }),
      safe: note(hot ? 'Ruby says they are safe' : 'Ruby is home', { phase: 'safe', k: 'safe', p: 'home' }), confirm: put({ p: 'confirm' }), keep: put({ p: 'alert' }), safeBy: note('You marked Ruby safe', { phase: 'safe', k: 'safe', p: 'home' }),
      tag: f.phase === 'safe' ? 'All clear' : f.late ? 'Running late' : 'School day', head: f.phase === 'safe' ? 'Ruby is safe' : f.phase === 'prompt' ? 'Waiting for Ruby' : 'Ruby is due home by ' + T(f.due),
      sub: f.phase === 'safe' ? 'Nothing else is due today.' : f.phase === 'prompt' ? 'Ruby was due at ' + T(f.due) + '. We are asking them now, and will tell you by ' + T(f.due + 5) + ' if there is no answer.' : 'We will tell you when Ruby checks in, or if they miss it.',
      canEdit: f.phase === 'wait' && !f.late, times: [930, 945, 960].map(v => { const on = f.due === v; return { t: T(v), on, mark: '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: put({ due: v }) }; }), log: f.log,
      alertHead: f.phase === 'help' ? 'Ruby needs help' : 'Ruby hasn\'t checked in', alertText: f.phase === 'help' ? 'Ruby pressed I need help at ' + T(f.at) + '.' : 'Ruby was due home at ' + T(f.due) + ' and did not answer the reminder.',
      facts: [{ a: 'Location', b: f.phase === 'help' ? 'Near the library, just now' : 'Near the school gate, ' + T(f.due - 25) }, { a: 'Phone', b: 'Online, battery 41%' }, { a: 'Usually with', b: 'Leo, from next door' }, { a: 'Other adult', b: f.nan ? 'Nan, told at ' + T(f.clock) : 'Nan, not told yet' }],
      call: put({ called: true }), called: !!f.called, callNote: 'In the real app, your phone would now call Ruby.',
      kidNews: f.nan ? 'Nan has been told as well.' : 'Mum can see where you are now.',
      canNan: !f.nan, nan: note('You asked Nan to check', { nan: 'asked' }), nanAsked: !!f.nan, nanNote: f.nan === 'auto' ? 'You had not answered for 5 minutes, so we told Nan too.' : 'Nan has been asked to check on Ruby.'
    };
  }
  handle(n) {
    const s = this.state, rest = s.told.filter(x => x !== n);
    this.setState({ phase: 'handling', turn: n, c: 'alert', upd: '', box: this.post(s.box, rest, { t: n + ' is handling the alert for Alex. We will tell you when there is news.' }) });
  }
  resume(skip) {
    const s = this.state;
    this.setState({ paused: false, clock: skip ? s.clock + s.pauseFor * 60 : s.clock, toldPause: false, log: this.addLog('Resumed', 'Check-ins are on'),
      box: s.toldPause ? this.post(s.box, this.ready(), { t: 'Alex has started safety check\u2011ins again.' }) : s.box });
  }
  skipStep() {
    const s = this.state;
    if (s.fam) return this.famSkip();
    if (s.paused) return this.resume(true);
    if (s.phase === 'silent') {
      if (s.stage === 'warn') return this.release();
      if (s.stage === 'hold') return this.setState({ stage: 'warn', c: 'inbox', mailSent: s.vault.some(v => v.rule === s.rule && this.mails(v).length), clock: s.clock + 7 * 1440, hold: s.hold + 7, box: this.post(s.box, this.ready(), { t: 'The hold has ended and Alex still has not checked in. We will release the files in 2 days.', link: 'Tell us', go: 'hold', hot: true }) });
      const more = this.rules().find(x => x > s.rule);
      return more && this.silent(more);
    }
    if (s.ask && s.phase === 'idle' && !s.asked) return this.setState({ asked: true, clock: s.clock + 30, box: this.post(s.box, [s.ask], { t: 'Alex has not answered yet. This is not an alert, and Alex\'s next check-in is ' + this.low(this.when(this.due())) + '. If you are worried, call Alex. If you think Alex is in danger, call 000.', hot: true }) });
    if (s.phase === 'idle') { const d = this.due(); this.setState({ phase: 'reminder', a: 'home', edit: false, dueAt: d, clock: d - 10 }); }
    else if (s.phase === 'reminder') this.setState({ phase: 'grace', a: 'alarm', clock: s.dueAt, left: s.grace * 60, silent: !s.perm.alarm, told: [], turn: '', sos: false });
    else if (s.phase === 'grace') this.setState({ phase: 'text', left: 300, clock: s.dueAt + s.grace - 5 });
    else if (s.phase === 'handling') this.setState({ phase: 'nudge', clock: s.clock + 30, c: 'inbox', who: s.turn, box: this.post(s.box, [s.turn], { t: 'Is there any news about Alex? If we do not hear from you, we will alert the next contact.', link: 'Give an update', go: 'alert', hot: true }) });
    else if (s.phase === 'clear') this.setState({ phase: 'idle', a: 'home', c: 'inbox', told: [], turn: '', undo: null, sos: false });
    else if (s.phase === 'alert' && s.reach === 'app') this.textNow();
    else this.alertNext();
  }
  jump(to) {
    const f = this.fresh(), mine = this.state.vault, kept = this.state.askOk;
    if (to !== 'setup') {
      const { rel } = this.state, order = [...f.order, ...this.state.order.filter(n => !f.order.includes(n))];
      Object.assign(f, { order, rel, who: order[0], box: Object.fromEntries(order.map(n => [n, []])) });
      f.vault = mine.length ? mine : this.samples();
      Object.assign(f, { a: 'home', phase: 'idle', sent: true, tested: true, answer: Object.fromEntries(f.order.map(n => [n, 'yes'])), covered: 600, log: [{ a: 'Checked in', b: 542 }, { a: 'Checked in', b: -905 }], askOk: kept, usual: this.state.usual.length ? this.state.usual : [{ m: 60, text: 'Evening run by the river', more: '' }], note: { kind: 'text', text: 'Walking the river track this morning, back by lunch.', at: 542 } });
      if (to === 'family') f.fam = { phase: 'wait', k: 'home', p: 'home', clock: 905, due: 945, late: false, nan: '', log: [{ a: 'Left for school', b: this.clockText(495) }] };
      if (to === 'missed' || to === 'alert') Object.assign(f, { a: 'alarm', phase: to === 'alert' ? 'text' : 'grace', dueAt: 1980, clock: 1980 });
    }
    this.setState({ ...f, seen: 0, view: to === 'alert' ? 'C' : 'A' }, () => { if (to === 'alert') this.alertNext(); if (to === 'files') this.silent(this.rules()[0] || 30); });
  }
  checkIn() {
    const s = this.state, how = s.method === 'tap' && this.guard() ? 'pin' : s.method;
    if (how === 'tap') this.success(); else this.setState({ a: how, entry: '', pinBad: false, faceBad: false });
  }
  back() {
    const p = this.state.phase;
    this.setState({ entry: '', want: '', sms: '', smsLast: '', a: p === 'grace' || p === 'text' ? 'alarm' : this.live() ? 'late' : p === 'silent' ? 'silence' : 'home' });
  }
  key(k) {
    const s = this.state;
    if (k === 'del') return this.setState({ entry: s.entry.slice(0, -1) });
    const e = (s.entry + k).slice(0, 4);
    if (e.length < 4) return this.setState({ entry: e, pinBad: false });
    if (e === s.pin) this.success(); else this.setState({ entry: '', pinBad: true });
  }
  renderVals() {
    const s = this.state, set = o => () => this.setState(o), P = s.phase, W = s.who;
    const pick = (cur, key) => ([v, t, d]) => ({ t, d, on: cur === v, mark: cur === v ? '✓ ' : '', line: cur === v ? '#0F5A56' : '#5F7F7C', bg: cur === v ? '#DDEFEC' : '#FFFFFF', pick: set({ [key]: v }) });
    const seg = (cur, v, t, go) => ({ t, on: cur === v, bg: cur === v ? '#FFFFFF' : 'transparent', fg: cur === v ? '#0E3130' : '#FFFFFF', pick: go });
    const active = this.live(), list = this.ready(), told = s.told.includes(W);
    const mine = (P === 'handling' || P === 'nudge') && s.turn === W;
    const status = n => ({ yes: 'Accepted', no: 'Declined', gone: 'Removed' }[s.answer[n]] || (s.sent ? 'Invited' : 'Not invited yet'));
    const is = {}, cv = {}, go = {};
    ['welcome', 'mobile', 'sched', 'verify', 'perms', 'details', 'contacts', 'waiting', 'test', 'home', 'pin', 'face', 'done', 'alarm', 'late', 'pause', 'settings', 'people', 'sos', 'vault', 'item', 'silence', 'more', 'note', 'sms', 'timer', 'person', 'history', 'steps', 'ownsms', 'mailinfo', 'mail', 'mailopen'].forEach(n => { is[n] = s.a === n; go[n] = set({ a: n }); });
    ['inbox', 'leave', 'invite', 'alert', 'confirm', 'cleared', 'script', 'hold', 'release', 'letter', 'email', 'emailopen'].forEach(n => { cv[n] = s.c === n; });
    const others = list.filter(n => n !== s.turn), nextUp = others[0] || s.turn;
    const left = this.rules().find(x => x > s.rule), due = s.vault.filter(v => v.rule === s.rule), it = s.item || { to: [], kind: 'file', rule: 30, name: '', body: '' };
    const change = o => () => this.setState({ item: { ...it, ...o }, itemErr: '', sure: false });
    const mails = this.mails(it), used = new Set([...s.vault.filter(v => v.id !== it.id), it].flatMap(v => this.mails(v).map(m => m.to.toLowerCase())));
    const okMail = t => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t), dueMail = due.filter(v => this.mails(v).length), firstMail = dueMail.length ? this.mails(dueMail[0])[0] : {};
    const ruleText = x => x === 'alert' ? 'as soon as an alert starts' : 'after ' + x + ' days of silence';
    const show = v => () => this.setState(v.kind === 'note' ? { letter: { name: v.name, body: v.body || 'This message is empty.', back: s.c }, c: 'letter' } : { openNote: v.name + ' would open here in the real app.' });
    const card = v => ({ t: v.name, d: v.kind === 'note' ? 'Message' : 'File, ' + this.fileSize(v.size), pick: show(v) });
    const shared = s.vault.filter(v => v.rule === 'alert' && v.to.includes(W));
    const now = s.fam ? { wait: 'Ruby, 12, walks home from school. Check in on Ruby\'s phone, or skip ahead.', prompt: 'Ruby is due home and the phone is asking. Nobody else has been told yet.', missed: s.fam.nan ? 'Two adults now know that Ruby has not checked in.' : 'Ruby has not answered, so their parent has been told.', help: 'Ruby has asked for help and their parent has been told.', safe: 'Ruby is safe and everyone knows.' }[s.fam.phase] : P === 'silent' ? (s.stage === 'warn' ? 'Alex has been silent for ' + this.days(s.rule + s.hold - 2) + '. ' + (due.some(v => v.to.length) ? 'Everyone gets a final warning before anything is released.' : 'Only Alex is warned, because these files go to an email address.') : s.stage === 'hold' ? s.holder + ' put the release on hold for 7 days.' : due.length ? dueMail.length ? 'The email has been sent. See what the recipient gets on the contact\'s phone.' : 'The files and messages were released only to the people Alex chose.' : 'Alex had nothing set to be released.') + (s.stage === 'released' && !left ? ' Alex can still check in to turn off the links.' : '')
      : P === 'setup' ? (s.a === 'waiting' && !list.length ? 'Alex has invited ' + this.and(s.order) + ". Open the invitation on the contact's phone and accept it." : 'Alex is setting up the app. Work through the steps on Alex\'s phone.')
      : s.ask && P === 'idle' ? s.ask + ' has asked if Alex is OK. ' + (s.asked ? 'There was no answer in 30 minutes, so ' + s.ask + ' has been told.' : 'Alex can answer by checking in.')
      : s.paused ? 'Check-ins are paused, so no alerts will go out.' : P === 'idle' ? (!list.length ? 'Alex has no active contacts, so nobody would be alerted.' : s.ended ? "Alex's timer has finished. Nothing else is due." : s.timer ? 'Alex has a timer running as well as the usual check-ins.' : 'All is well. Alex can check in early or wait for the reminder.')
      : { reminder: 'A check-in is due in 10 minutes and Alex has a reminder.', grace: 'Alex missed the check-in. ' + (s.perm.alarm ? 'The alarm is ringing' : 'The phone alarm is off, so only notifications appear') + ", and contacts haven't been alerted yet.", text: 'Five minutes are left. Alex has also been sent a text message.',
        alert: s.reach === 'app' ? s.turn + ' has the app, so got a free notification first. A text and call follow if it is not opened in 2 minutes.' : s.reach === 'opened' ? s.turn + ' opened the notification, so no text was needed.' : s.turn + ' has been texted and called. See what arrives on the contact\'s phone.', handling: s.turn + ' has taken responsibility for finding Alex.', nudge: s.turn + ' has gone quiet, so the app has asked for an update.', clear: 'The alert is over. Everyone who was alerted has been told.' }[P];
    const skipLabel = s.fam ? { wait: 'Skip to ' + this.clockText(s.fam.due), prompt: 'Skip 5 minutes with no answer', safe: 'Start this again' }[s.fam.phase] || (s.fam.nan ? '' : 'Skip 5 minutes with no answer') : P === 'silent' ? { warn: 'Skip 2 days to the release', hold: 'Skip to the end of the hold', released: left ? 'Skip to the next release' : '' }[s.stage] : s.paused ? 'Skip to the end of the pause' : P === 'setup' || (P === 'idle' && (s.ended || !list.length)) ? '' : P === 'idle' && s.ask && !s.asked ? 'Skip 30 minutes with no answer' : { idle: 'Skip to the reminder', reminder: 'Skip to a missed check-in', grace: 'Skip to the last 5 minutes', text: 'Skip to the end of the timer', alert: s.reach === 'app' ? 'Skip 2 minutes, not opened' : 'Skip ' + (s.reach === 'text' && s.appFirst ? 3 : 5) + ' minutes with no answer', handling: 'Skip 30 minutes with no update', nudge: 'Skip 10 minutes with no answer', clear: 'Finish this alert' }[P];
    const home = s.paused ? { tag: 'Paused', bg: '#FFEDBE', fg: '#0E3130', k: 'Check-ins resume', big: this.when(s.clock + s.pauseFor * 60) } : s.ended ? { tag: 'No timer running', bg: '#E6EEEC', fg: '#0E3130', k: 'Your last timer', big: 'Finished' }
      : P === 'reminder' ? { tag: 'Check-in due soon', bg: '#FFEDBE', fg: '#0E3130', k: this.timed() ? 'Your timer ends' : 'Please check in by', big: this.when(s.dueAt) } : { tag: list.length ? 'Protected' : 'Not protected', bg: list.length ? '#DDEFEC' : '#FFEDBE', fg: list.length ? '#0F5A56' : '#0E3130', k: s.timer && this.due() === s.timer.at ? 'Your timer ends' : 'Next check-in', big: this.when(this.due()) };
    const chain = ['mobile', 'sched', 'verify', 'perms', 'details', 'contacts'], to = n => () => this.setState({ a: s.edit ? 'settings' : n, edit: false });
    const names = this.and(list), people = s.rel, thenList = list.slice(1).map(n => ', then ' + n).join('');
    const text = k => e => this.setState({ [k]: e.target.value });
    const flip = k => () => this.setState({ perm: { ...s.perm, [k]: !s.perm[k] } });
    const answer = v => () => { const a = { ...s.answer, [W]: v }; this.setState({ answer: a, c: 'inbox', box: this.post(s.box, [W], { t: v === 'yes' ? 'Thank you. You are now a trusted contact for Alex.' : 'You declined. Alex has been told. You can still open the invitation if you change your mind.' }) }); };
    const openAlert = () => this.setState({ c: 'alert', played: '', ...(P === 'alert' && s.reach === 'app' && s.turn === W ? { reach: 'opened' } : {}) }), idle = P === 'idle' && !s.paused && !s.ended, count = this.count();
    return {
      refA: this.refA = this.refA || (e => { this.elA = e; }), refC: this.refC = this.refC || (e => { this.elC = e; }),
      is, cv, go, now, skipLabel, home, pin: s.pin, mobile: s.mobile, who: W, narrow: s.narrow,
      showG: !s.narrow || s.view === 'G', showA: !s.fam && (!s.narrow || s.view === 'A'), showC: !s.fam && (!s.narrow || s.view === 'C'), showK: !!s.fam && (!s.narrow || s.view === 'A'), showD: !!s.fam && (!s.narrow || s.view === 'C'), isFam: !!s.fam, fam: this.famVals(),
      kid: Object.fromEntries(['home', 'prompt', 'ask', 'told', 'see', 'safe'].map(k => [k, !!s.fam && s.fam.k === k])), par: Object.fromEntries(['home', 'alert', 'confirm'].map(k => [k, !!s.fam && s.fam.p === k])),
      lay: s.narrow ? { flex: '1 1 100%', min: '0', full: 'calc(100dvh - 60px - env(safe-area-inset-bottom))', top: 'env(safe-area-inset-top)', gap: '0', bar: '52px', barPad: '0 16px', r1: '0', bezel: '0', grow: '1', h: '100%', r2: '0', head: 'none', headPad: 'calc(24px + env(safe-area-inset-top)) 18px 24px', page: '0 0 calc(60px + env(safe-area-inset-bottom))' }
        : { flex: '0 1 350px', min: '300px', full: 'auto', top: '0', gap: '12px', bar: '48px', barPad: '0', r1: '48px', bezel: '11px', grow: 'none', h: '680px', r2: '38px', head: '420px', headPad: '0', page: '36px clamp(16px, 3vw, 40px)' },
      sound: s.sound, soundText: s.sound ? 'On' : 'Off', flipSound: () => { if (!s.sound) this.beep(); this.setState({ sound: !s.sound }); }, zoom: s.big ? 1.2 : 1, big: s.big, flipBig: set({ big: !s.big }), bigText: s.big ? 'On' : 'Off', askOk: s.askOk, flipAsk: set({ askOk: !s.askOk }), askText: s.askOk ? 'On' : 'Off',
      asked: !!s.ask && P !== 'clear', askHead: s.ask + ' is asking if you are OK', canAsk: s.askOk && P === 'idle' && !s.paused && !s.ended && !s.ask && s.answer[W] === 'yes' && ['home', 'done'].includes(s.a),
      askAlex: () => this.setState({ ask: W, asked: false, box: this.post(s.box, [W], { t: 'We have asked Alex. We will tell you when Alex answers, or if there is no answer in 30 minutes.' }) }),
      canAdd: s.order.length < 5, addPerson: set({ a: 'person', pname: '', prel: '', perErr: '' }), pname: s.pname, prel: s.prel, perErr: s.perErr, setPname: e => this.setState({ pname: e.target.value.slice(0, 14), perErr: '' }), setPrel: text('prel'), perLabel: P === 'setup' ? 'Add contact' : 'Add and send invitation', perBack: set({ a: P === 'setup' ? 'contacts' : 'people' }),
      savePerson: () => {
        const n = s.pname.trim(), have = s.order.some(x => x.toLowerCase() === n.toLowerCase());
        if (!n || have) return this.setState({ perErr: n ? 'You already have a contact called ' + n + '.' : 'Enter a first name.' });
        const box = { ...s.box, [n]: P === 'setup' ? [] : [{ t: 'Alex Taylor would like you to be a trusted contact on Deadman\'s Switch, a check\u2011in app.', link: 'View the invitation', go: 'invite' }] };
        this.setState({ order: [...s.order, n], rel: { ...s.rel, [n]: n + (s.prel.trim() ? ', ' + s.prel.trim() : '') }, box, a: P === 'setup' ? 'contacts' : 'people', ...(P === 'setup' ? {} : { who: n, c: 'inbox' }) });
      },
      updates: ['On my way', "I'm there now", "Can't get in"].map(t => { const on = s.upd === t; return { t, on, mark: on ? '\u2713 ' : '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: () => on || this.setState({ upd: t, phase: 'handling', box: this.post(s.box, s.told.filter(n => n !== W), { t: 'Update from ' + W + ': ' + t + '.' }) }) }; }),
      updNote: s.upd ? 'Sent to ' + this.and(['Alex', ...s.told.filter(n => n !== W)]) + '.' : '',
      canApp: P === 'idle' && s.answer[W] === 'yes', hasApp: !!s.app[W], appText: s.app[W] ? 'On' : 'Off', flipApp: () => this.setState({ app: { ...s.app, [W]: !s.app[W] } }),
      ownText: set({ a: 'ownsms', ownMsg: 'I need help. Please call me now. If I don\'t answer, call 000.' }), ownTo: this.and(list), ownBody: s.ownMsg, setOwn: text('ownMsg'), isSos: s.sos && active, ownBack: set({ a: active ? 'late' : 'sos' }),
      sendOwn: () => s.ownMsg.trim() && this.setState({ a: active ? 'late' : 'home', c: 'inbox', log: this.addLog('Texted from your phone', 'To ' + this.and(list)), box: this.post(s.box, list, { t: 'Alex: ' + s.ownMsg.trim(), via: 'own', hot: true }) }),
      canLeave: P === 'idle' && s.answer[W] === 'yes', askLeave: set({ c: 'leave' }),
      leave: () => this.setState({ c: 'inbox', ask: s.ask === W ? null : s.ask, answer: { ...s.answer, [W]: 'gone' }, vault: s.vault.map(v => ({ ...v, to: v.to.filter(x => x !== W) })), log: this.addLog(W + ' stepped down', 'No longer a contact'), box: this.post(s.box, [W], { t: 'You are no longer a trusted contact for Alex. We have told Alex.' }) }),
      covered: P === 'idle' && !s.paused && !s.ended && list.length > 0,
      steps: (d => [[d - 10, 'Your phone reminds you.'], [d, s.perm.alarm ? 'An alarm rings, even in silent mode.' : 'You get a notification. Your phone alarm is off.'], [d + s.grace - 5, 'We send you a text message as well.'], ...list.map((n, i) => [d + s.grace + i * 5, (i ? 'If there is no answer, we ' : 'We ') + (s.app[n] ? 'notify ' + n + ' in the app, then text and call if it isn\'t opened in 2 minutes.' : 'text and call ' + n + '.')])].map(([t, b]) => ({ a: this.clockText(t), b })))(P === 'idle' ? this.due() : s.dueAt),
      noCover: P === 'idle' && !list.length, quiet: s.quiet, quietText: s.quiet ? 'On' : 'Off', flipQuiet: set({ quiet: !s.quiet, covered: 0, moved: null }), qFrom: s.qFrom, qTo: s.qTo, setQFrom: e => { if (e.target.value) this.setState({ qFrom: e.target.value, covered: 0, moved: null }); }, setQTo: e => { if (e.target.value) this.setState({ qTo: e.target.value, covered: 0, moved: null }); },
      kept: s.a !== 'welcome' && !!this.store, wipe: () => { this.setState({ ...this.fresh(), big: false, sound: false, seen: 0, view: s.narrow ? 'G' : 'A' }); },
      dueSoon: P === 'reminder' && !this.timed(), canTimer: idle && list.length > 0 && !s.timer && s.sched !== 'once', noTimer: idle && list.length > 0 && !s.timer, timing: !!s.timer && (P === 'idle' || P === 'reminder') && !s.paused, timerHead: s.timer ? 'Timer ends at ' + this.clockText(s.timer.at) : '', timerText: s.timer ? s.timer.text : '',
      timers: [[30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']].map(([v, t]) => [v, t, 'Ends ' + this.low(this.when(s.clock + v))]).map(pick(s.timerFor, 'timerFor')), timerPlan: s.timerPlan, setTimerPlan: text('timerPlan'),
      hasUsual: s.usual.length > 0, usual: s.usual.map(u => ({ t: u.text, d: this.span(u.m) + (u.more ? '. ' + u.more : ''), pick: () => this.setState({ a: 'home', timer: { at: s.clock + u.m, text: u.text, more: u.more }, log: this.addLog('Timer started', s.clock) }) })),
      timerMore: s.timerMore, setTimerMore: text('timerMore'), keepTimer: s.keepTimer, keepText: s.keepTimer ? 'On' : 'Off', flipKeep: set({ keepTimer: !s.keepTimer }),
      canLow: idle && !s.fam && list.length > 0, lowLabel: s.low ? 'Charge Alex\'s phone' : 'Run Alex\'s battery low', goLow: set({ low: !s.low, lowTold: false, a: 'home', view: 'A' }), lowBattery: s.low && (P === 'idle' || P === 'reminder') && !s.paused, canTellLow: !s.lowTold, lowTold: s.lowTold, lowNote: 'We told ' + this.and(list) + '.',
      tellLow: () => this.setState({ lowTold: true, log: this.addLog('Battery low', 'Contacts told'), box: this.post(s.box, list, { t: 'Alex\'s phone battery is low and may turn off. This is not an alert. The next check-in is ' + this.low(this.when(this.due())) + '.' }) }),
      startTimer: () => this.setState({ a: 'home', timer: { at: s.clock + s.timerFor, text: s.timerPlan.trim(), more: s.timerMore.trim() }, usual: s.keepTimer && s.timerPlan.trim() ? [{ m: s.timerFor, text: s.timerPlan.trim(), more: s.timerMore.trim() }, ...s.usual.filter(u => u.text !== s.timerPlan.trim())].slice(0, 4) : s.usual, timerMore: '', keepTimer: false, timerPlan: '', log: this.addLog('Timer started', s.clock) }), endTimer: () => this.confirmThen('timer'), addTimer: () => this.setState({ phase: 'idle', timer: { ...s.timer, at: s.timer.at + 30 } }), finishLabel: s.edit ? 'Done' : 'Finish setup', moreLabel: s.sched === 'once' ? 'Add time' : 'More time', moreHead: s.sched === 'once' ? 'Add time to your timer' : 'Need more time?',
      mores: [[30, '30 minutes'], [60, '1 hour'], [120, '2 hours']].map(([v, t]) => [v, t + ' later', this.when(this.dueBase() + v)]).map(pick(s.move, 'move')), moveIt: () => this.confirmThen('move'),
      isDaily: s.sched === 'daily', someDays: s.days.length < 7, days: this.dayNames.map((n, i) => { const on = s.days.includes(i); return { t: n[0], l: n, on, line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#0F5A56' : '#FFFFFF', fg: on ? '#FFFFFF' : '#0E3130', pick: () => { const d = on ? s.days.filter(x => x !== i) : [...s.days, i]; if (d.length) this.setState({ days: d, covered: 0, moved: null }); } }; }),
      canNote: P === 'idle' && !s.ended, newNote: set({ a: 'note', noteErr: '', draft: { kind: 'text', text: '', secs: 0, rec: false } }),
      noteKinds: [['text', 'Write'], ['voice', 'Voice']].map(([v, t]) => { const on = s.draft.kind === v; return { t, on, mark: on ? '\u2713 ' : '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: set({ noteErr: '', draft: { ...s.draft, kind: v, rec: false } }) }; }),
      noteText: s.draft.kind === 'text', noteVoice: s.draft.kind === 'voice', noteBody: s.draft.text, setNote: e => this.setState({ noteErr: '', draft: { ...s.draft, text: e.target.value } }), noteErr: s.noteErr,
      recTime: this.secs(s.draft.secs), recMsg: s.draft.rec ? 'Recording. Up to 30 seconds.' : s.draft.secs ? 'Recorded. Save it, or record again.' : 'Up to 30 seconds', recLabel: s.draft.rec ? 'Stop' : s.draft.secs ? 'Record again' : 'Record',
      record: () => this.setState({ noteErr: '', draft: { ...s.draft, rec: !s.draft.rec, secs: s.draft.rec ? Math.max(1, s.draft.secs) : 0 } }),
      saveNote: () => { const d = s.draft; if (d.kind === 'text' ? !d.text.trim() : d.rec || !d.secs) return this.setState({ noteErr: d.kind === 'text' ? 'Write something first, or skip.' : d.rec ? 'Stop recording first.' : 'Record something first, or skip.' }); this.setState({ a: 'home', note: { kind: d.kind, text: d.text.trim(), secs: d.secs, at: s.last }, log: this.addLog(d.kind === 'text' ? 'Note saved' : 'Voice note saved', s.last) }); },
      hasNote: !!s.note, noteHead: 'Alex\'s note, ' + (s.note ? this.low(this.when(s.note.at)) : ''), noteIsText: !!s.note && s.note.kind === 'text', noteIsVoice: !!s.note && s.note.kind === 'voice', noteShow: !s.note ? '' : s.note.kind === 'text' ? s.note.text : 'Play voice note, ' + this.secs(s.note.secs), playNote: set({ played: 'The voice note would play here in the real app.' }), played: s.played,
      sms: s.sms, setSms: text('sms'), smsBad: !!s.smsLast, smsLast: s.smsLast, smsAsk: (s.sos ? 'You asked for help and your contacts have been alerted.' : active ? 'Your contacts have been alerted.' : 'You missed a check-in.') + ' If you are safe, reply OK and your PIN.',
      sendSms: () => { const m = s.sms.trim().match(/^ok\W*(\d{4})$/i); if (m && m[1] === s.pin) this.setState({ sms: '', smsLast: '' }, () => this.success()); else if (s.sms.trim()) this.setState({ smsLast: s.sms.trim(), sms: '' }); },
      views: [seg(s.view, 'G', 'Guide', set({ view: 'G' })), seg(s.view, 'A', s.fam ? 'Ruby' : 'Alex', set({ view: 'A' })), seg(s.view, 'C', (s.fam ? 'Parent' + (s.view !== 'C' && s.fam.p === 'alert' ? ' (new)' : '') : 'Contact') + (s.view !== 'C' && count > s.seen ? ' (new)' : ''), set({ view: 'C', seen: count }))],
      whos: s.order.map(n => seg(W, n, n, set({ who: n, c: 'inbox' }))),
      jumps: [['setup', 'Setup'], ['home', 'Everyday check-in'], ['missed', 'Missed check-in'], ['alert', 'Contact alert'], ['files', 'Long silence'], ['family', 'Parent and child']].map(([k, t]) => ({ t, pick: () => this.jump(k) })),
      skip: () => { this.skipStep(); if (s.narrow) this.setState({}, () => { const x = this.state, c = x.fam ? x.fam.p === 'alert' : ['alert', 'nudge'].includes(x.phase) || !!(x.asked && x.ask); this.setState({ view: c ? 'C' : 'A', seen: c ? this.count() : x.seen }); }); },
      edit: s.edit, notEdit: !s.edit, stepOf: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(n => [n, s.edit ? 'Settings' : 'Step ' + n + ' of 7'])),
      prev: () => this.setState({ a: chain[chain.indexOf(s.a) - 1] || 'welcome', pinErr: '' }), schedNext: to('verify'), permNext: to('details'), detailNext: to('contacts'),
      setMobile: text('mobile'), setPin: e => this.setState({ pin: e.target.value.replace(/\D/g, '').slice(0, 4), pinErr: '' }), pinErr: s.pinErr,
      pinNext: () => s.pin.length === 4 ? to('perms')() : this.setState({ pinErr: 'Enter 4 digits to continue.' }),
      time: s.time, setTime: e => { if (e.target.value) this.setState({ time: e.target.value, moved: null, covered: 0, ended: false }); }, every: s.every, setEvery: e => this.setState({ every: e.target.value, moved: null, covered: 0 }), isHours: s.sched === 'hours',
      timeLabel: { daily: 'Check in at', hours: 'Starting at', once: 'Home by' }[s.sched], dueText: this.low(this.when(this.due())),
      addr: s.addr, med: s.med, acc: s.acc, setAddr: text('addr'), setMed: text('med'), setAcc: text('acc'),
      sets: [['sched', 'Schedule', s.sched === 'hours' ? 'Every ' + s.every + ' hours' : (s.sched === 'daily' ? this.daysText() + ' at ' : 'One-off, by ') + this.clockText(s.sched === 'daily' ? this.dueBase() : this.due())], ['verify', 'Check-in method', { tap: 'One tap', pin: 'PIN', face: 'Face ID' }[s.method]], ['people', 'Trusted contacts', names], ['details', 'Emergency details', s.addr || 'No address given'], ['perms', 'Alarm, notifications and location', s.perm.alarm ? 'Alarm is on' : 'Alarm is off'], ['test', 'Run a test alert', 'Check that your contacts get the message']].map(([k, t, d]) => ({ t, d, pick: set({ a: k, edit: k !== 'people', ...(k === 'test' ? { tested: false } : {}) }) })),
      manage: s.order.map((n, i) => ({ a: (i + 1) + '. ' + people[n], b: status(n) + (s.answer[n] === 'yes' ? (s.app[n] ? '. Has the app, so notified first' : '. Gets texts and calls') : ''), up: i > 0 && s.answer[n] === 'yes', can: s.answer[n] === 'yes' && list.length > 1, out: s.answer[n] === 'no' || s.answer[n] === 'gone' || !s.answer[n],
        first: set({ order: [n, ...s.order.filter(x => x !== n)] }), drop: () => this.setState({ answer: { ...s.answer, [n]: 'gone' }, vault: s.vault.map(v => ({ ...v, to: v.to.filter(x => x !== n) })), box: this.post(s.box, [n], { t: 'You are no longer a trusted contact for Alex.' }) }),
        again: () => this.setState({ answer: { ...s.answer, [n]: '' }, who: n, c: 'inbox', box: this.post(s.box, [n], { t: 'Alex Taylor would like you to be a trusted contact on Deadman\'s Switch, a check\u2011in app.', link: 'View the invitation', go: 'invite' }) }) })),
      manageNote: list.length > 1 ? '' : !list.length ? 'You have no active contacts. Invite someone again, or add someone new.' : names + ' is your only active contact, so cannot be removed.',
      cover: !list.length ? '' : list.length > 1 ? 'If you miss it, we alert ' + list[0] + ' first' + thenList + '.' : 'If you miss it, we alert ' + names + '.', early: P === 'idle', earlyNote: s.timer ? 'This checks you in and leaves the timer running.' : s.sched === 'once' ? 'Tap when you are home to end the timer.' : 'You can tap any time. Your next check-in stays the same.',
      pauses: [[4, '4 hours'], [24, '24 hours'], [72, '3 days']].map(([v, t]) => [v, t, 'Resumes ' + this.low(this.when(s.clock + v * 60))]).map(pick(s.pauseFor, 'pauseFor')),
      tell: s.tell, tellText: s.tell ? 'On' : 'Off', flipTell: set({ tell: !s.tell }), newTimer: set({ moved: null, ended: false, covered: 0, a: 'sched', edit: true }),
      lateBy: s.method === 'face' ? 'Face ID or your PIN' : 'your PIN', pinWrong: s.pinBad ? "That PIN doesn't match. Try again." : '',
      isOnce: s.sched === 'once', trip: s.trip, setTrip: text('trip'), care: s.care, setCare: text('care'),
      sosText: 'We will ' + (s.app[list[0]] ? 'notify ' + list[0] + ' in the app straight away, then text and call if it isn\'t opened in 2 minutes' : 'text and call ' + (list[0] || 'your contact') + ' straight away') + '.' + (list[1] ? ' If there is no answer, we try ' + this.and(list.slice(1)) + '.' : ''),
      sos: () => this.setState({ sos: true, dueAt: s.clock, told: [], turn: '' }, () => this.alertNext()),
      vaultLabel: 'Files and messages' + (s.vault.length ? ' (' + s.vault.length + ')' : ''), noVault: !s.vault.length,
      vault: s.vault.map(v => ({ t: v.name, d: v.to.length || this.mails(v).length ? 'To ' + this.whoGets(v) + ', ' + ruleText(v.rule) : 'Nobody chosen. Tap to fix.', pick: () => this.setState({ a: 'item', item: { ...v }, itemErr: '', sure: false }) })),
      addFile: set({ a: 'item', itemErr: '', sure: false, item: { kind: 'file', name: '', size: 0, to: [], rule: 30 } }), addNote: set({ a: 'item', itemErr: '', sure: false, item: { kind: 'note', name: '', body: '', to: [], rule: 30 } }),
      itemHead: it.id ? 'Edit' + (it.kind === 'file' ? ' file' : ' message') : it.kind === 'file' ? 'Add a file' : 'Write a message', itemFile: it.kind === 'file', itemNote: it.kind === 'note', itemOld: !!it.id,
      pickFile: e => { const f = e.target.files && e.target.files[0]; if (f) change({ name: f.name, size: f.size })(); }, fileNote: it.name ? it.name + ', ' + this.fileSize(it.size) + '. The prototype reads only the name and size.' : 'The file stays on your device. The prototype reads only its name and size.',
      itemName: it.name, itemBody: it.body || '', setItemName: e => change({ name: e.target.value })(), setItemBody: e => change({ body: e.target.value })(),
      itemTo: list.map(n => { const on = it.to.includes(n); return { t: n, on, mark: on ? '\u2713 ' : '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: change({ to: on ? it.to.filter(x => x !== n) : [...it.to, n] }) }; }),
      hasMail: mails.length > 0, mails: mails.map(m => ({ a: m.to, b: ({ key: 'Private, opens with their key', code: 'Private, code held by ' + m.who }[m.open] || 'Easy to open') + (m.alt ? '. Then ' + m.alt + ' if it bounces' : ''), drop: change({ mail: mails.filter(x => x !== m) }), l: 'Remove ' + m.to })), canMail: mails.length < 3 && used.size < 10,
      addMail: set({ a: s.mailKnown ? 'mail' : 'mailinfo', mailTo: '', mailAlt: '', mailErr: '', mailOpen: 'easy', mailKey: '', mailWho: '', mailCode: '' }), mailNext: set({ a: 'mail', mailKnown: true }), mailBack: set({ a: 'item' }),
      mailTo: s.mailTo, mailAlt: s.mailAlt, mailErr: s.mailErr, setMailTo: e => this.setState({ mailTo: e.target.value, mailErr: '' }), setMailAlt: e => this.setState({ mailAlt: e.target.value, mailErr: '' }),
      saveMail: () => {
        const to = s.mailTo.trim(), alt = s.mailAlt.trim();
        const e = !okMail(to) ? 'Enter a full email address.' : alt && !okMail(alt) ? 'Check the second address.' : alt.toLowerCase() === to.toLowerCase() ? 'Use a different second address.' : mails.some(m => m.to.toLowerCase() === to.toLowerCase()) ? 'You already added that address.' : '';
        if (e) return this.setState({ mailErr: e });
        this.setState({ a: 'mailopen', mailErr: '' });
      },
      mailWays: [['easy', 'Easy to open', 'The email has everything they need'], ['key', 'Private, with their key', 'For newsrooms that publish an encryption key'], ['code', 'Private, with a code', 'Someone you trust passes on the code']].map(([v, t, d]) => { const on = s.mailOpen === v; return { t, d, on, mark: on ? '\u2713 ' : '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: () => this.setState({ mailOpen: v, mailErr: '', mailCode: v === 'code' ? s.mailCode || String(Math.floor(1e7 + Math.random() * 9e7)).replace(/(....)/, '$1 ') : s.mailCode }) }; }),
      privNote: mails.some(m => m.open === 'easy') ? 'This file also has an easy to open address, so we could still open it.' : 'We can\'t read this file.',
      isEasy: s.mailOpen === 'easy', isKey: s.mailOpen === 'key', isCode: s.mailOpen === 'code', mailCode: s.mailCode, mailKey: s.mailKey, mailWho: s.mailWho, setMailKey: e => this.setState({ mailKey: e.target.value, mailErr: '' }), setMailWho: e => this.setState({ mailWho: e.target.value, mailErr: '' }), mailAgain: set({ a: 'mail', mailErr: '' }),
      addWay: () => {
        const who = s.mailWho.trim(), way = s.mailOpen;
        const e = way === 'key' && !s.mailKey.trim() ? 'Paste their public key.' : way === 'code' && !who ? 'Enter who will pass on the code.' : '';
        if (e) return this.setState({ mailErr: e });
        this.setState({ a: 'item', itemErr: '', mailCode: '', mailKey: '', item: { ...it, mail: [...mails, { to: s.mailTo.trim(), alt: s.mailAlt.trim(), open: way, who, code: way === 'code' ? s.mailCode : '' }], rule: it.rule === 'alert' ? 30 : it.rule } });
      },
      gotEasy: (firstMail.open || 'easy') === 'easy', gotKey: firstMail.open === 'key', gotCode: firstMail.open === 'code' && !s.mailGot.startsWith('ok'), gotFiles: firstMail.open !== 'key' && (firstMail.open !== 'code' || s.mailGot === 'ok'),
      codeTry: s.mailGot === 'ok' ? '' : s.mailGot, setCodeTry: e => this.setState({ mailGot: e.target.value, mailErr: '' }),
      tryCode: () => { const n = x => String(x || '').replace(/\D/g, ''); this.setState(n(s.mailGot) && n(s.mailGot) === n(firstMail.code) ? { mailGot: 'ok', mailErr: '' } : { mailErr: 'That code is not right. Check it with the person who gave it to you.' }); },
      showEmail: P === 'silent' && s.mailSent, openEmail: set({ c: s.c === 'email' ? 'inbox' : 'email' }), emailLabel: s.c === 'email' ? 'Back to ' + W + '\'s messages' : 'See the email that was sent', emailTo: firstMail.to || '', emailOn: !s.mailOff, emailOff: !!s.mailOff,
      emailNote: s.mailOff, readEmail: set({ c: 'emailopen', openNote: '', mailGot: '', mailErr: '' }), openEmail2: set({ c: 'email' }), emailItems: dueMail.filter(v => this.mails(v).some(m => m.to === firstMail.to)).map(card), lockNote: set({ openNote: 'Nothing is downloaded in this prototype.' }), report: set({ mailOff: 'Reported. We will turn off the link while we look into it.', c: 'email' }), noMail: set({ mailOff: 'We will never email this address again.', c: 'email' }),
      itemRule: [...(mails.length ? [] : [['alert', 'When an alert starts', 'For care plans or medical details']]), [7, 'After 7 days of silence', 'For urgent instructions'], [30, 'After 30 days of silence', 'For bills, insurance and letters'], [90, 'After 90 days of silence', 'For long trips or patchy signal']].map(([v, t, d]) => { const on = it.rule === v; return { t, d, on, mark: on ? '\u2713 ' : '', line: on ? '#0F5A56' : '#5F7F7C', bg: on ? '#DDEFEC' : '#FFFFFF', pick: change({ rule: v }) }; }),
      ruleNote: it.rule === 'alert' ? 'They lose access when the alert ends.' : mails.length ? 'We warn only you, on each of the last three days. Your contacts are not told about emailed files and can\'t hold them.' : 'We warn you and your contacts first. You can stop it by checking in.', itemErr: s.itemErr,
      saveItem: () => { const e = !it.name.trim() ? (it.kind === 'file' ? 'Choose a file first.' : 'Give your message a title.') : !it.to.length && !mails.length ? 'Choose who gets it.' : ''; if (e) return this.setState({ itemErr: e }); this.setState({ a: 'vault', item: null, vault: it.id ? s.vault.map(v => v.id === it.id ? it : v) : [...s.vault, { ...it, id: Date.now() }] }); },
      dropLabel: s.sure ? 'Tap again to delete' : 'Delete', dropItem: () => s.sure ? this.setState({ a: 'vault', item: null, sure: false, vault: s.vault.filter(v => v.id !== it.id) }) : this.setState({ sure: true }),
      silTag: { warn: 'Final warning', hold: 'On hold', released: 'Released' }[s.stage] || '', silHead: { warn: 'Your files will be released in 2 days', hold: (s.holder || '') + ' has paused the release', released: 'Your files have been released' }[s.stage] || '',
      silText: { warn: 'You have not checked in for ' + this.days(s.rule + s.hold - 2) + '. Check in with ' + (s.method === 'face' ? 'Face ID or your PIN' : 'your PIN') + ' to stop this.' + (dueMail.length ? ' We warn you on each of the last three days before an email goes.' : ''), hold: (dueMail.length ? 'Your contacts\' files are on hold for 7 days. Emailed files still go on time.' : 'Nothing will be released for 7 days.') + ' Check in to cancel it completely.', released: 'Check in to turn off the links. Anything already opened cannot be taken back.' }[s.stage] || '',
      silItems: due.map(v => ({ a: v.name, b: v.to.length || this.mails(v).length ? 'To ' + this.whoGets(v) : 'Nobody chosen' })), silBtn: s.stage === 'released' ? "I'm OK, turn off links" : "I'm OK, stop the release",
      silDays: this.days(s.rule + s.hold - 2), silLeft: '2 days', silRule: this.days(s.rule),
      hold: () => this.setState({ stage: 'hold', holder: W, c: 'inbox', box: this.post(s.box, list, { t: W + ' has put the release on hold for 7 days. Alex has been told.' }) }),
      proved: !!s.proved[W], unproved: !s.proved[W], prove: () => this.setState({ proved: { ...s.proved, [W]: true } }), mineItems: s.vault.filter(v => v.rule !== 'alert' && v.rule <= s.rule && v.to.includes(W)).map(card),
      hasShared: shared.length > 0, shared: shared.map(card), openNote: s.openNote, letterName: s.letter ? s.letter.name : '', letterBody: s.letter ? s.letter.body : '', letterBack: set({ c: s.letter ? s.letter.back : 'inbox' }),
      alertHead: s.sos ? 'Alex needs help' : 'Alex missed a check\u2011in',
      askSafe: set({ c: 'confirm' }), canUndo: !!s.undo && s.by === W, undo: () => this.undoClear(), callAlex: set({ rang: true }), rang: s.rang,
      script: (s.sos ? 'Alex used a safety app to ask for help ' + this.ago(s.clock - s.dueAt) + '.' : 'Alex missed a safety check-in ' + this.span(Math.max(0, s.clock - s.dueAt)) + " ago and isn't answering.") + " The last check-in was " + this.low(this.when(s.last)) + '.' + (s.addr ? " Alex's address is " + s.addr + '.' : '') + (s.med ? ' Medical notes: ' + s.med + '.' : '') + (this.timed() && s.timer.text ? ' Alex\'s plan was: ' + s.timer.text + (s.timer.more ? '. ' + s.timer.more : '') + '.' : s.sched === 'once' && s.trip ? ' Alex\'s plan was: ' + s.trip + '.' : ''),
      scheds: [['daily', 'Once a day', 'Choose the time and the days'], ['hours', 'Every few hours', 'With quiet hours if you want them'], ['once', 'One-off timer', 'For a trip, a date or working alone']].map(pick(s.sched, 'sched')).map((o, i) => ({ ...o, pick: () => { const k = ['daily', 'hours', 'once'][i]; if (k !== s.sched) this.setState({ sched: k, moved: null, covered: 0, ended: false, time: k === 'once' ? '23:00' : '09:00' }); } })),
      graces: [[15, '15 min'], [30, '30 min'], [60, '1 hour']].map(pick(s.grace, 'grace')),
      methods: [['tap', 'One tap', 'Fastest'], ['pin', 'PIN', 'Stops someone else checking in for you'], ['face', 'Face ID', 'Your face data stays on your phone']].map(pick(s.method, 'method')),
      perms: [['alarm', 'Phone alarm', 'Rings even in silent mode'], ['notes', 'Notifications', 'Reminds you before a check-in'], ['place', 'Location (optional)', 'Shared with contacts only during an alert']].map(([k, t, d]) => ({ t, d, on: s.perm[k], s: s.perm[k] ? 'On' : 'Off', c: s.perm[k] ? '#0F5A56' : '#A3231C', pick: flip(k) })),
      people: s.order.map((n, i) => ({ a: (i + 1) + '. ' + people[n], b: status(n) })),
      invite: () => this.setState({ a: 'waiting', sent: true, box: this.post(s.box, s.order.filter(n => s.answer[n] !== 'yes'), { t: 'Alex Taylor would like you to be a trusted contact on Deadman\'s Switch, a check‑in app.', link: 'View the invitation', go: 'invite' }) }),
      noAccept: !list.length, hasAccept: list.length > 0, accept: answer('yes'), decline: answer('no'),
      testMsg: (s.perm.alarm ? 'Your alarm rang' : 'Your phone alarm is off, so it did not ring') + ', and your contacts got their messages.',
      tested: s.tested, notTested: !s.tested, runTest: () => this.setState({ tested: true, c: 'inbox', box: this.post(s.box, list, { t: 'TEST ONLY. Alex is safe. This is how an alert will reach you.' }) }),
      finish: () => s.edit ? this.setState({ a: 'settings', edit: false }) : this.setState({ a: 'home', phase: 'idle', last: s.clock, log: [{ a: 'Protection started', b: s.clock }] }),
      warnAlarm: !s.perm.alarm, alarmOn: flip('alarm'),
      canCheck: list.length > 0 && !s.paused && !s.ended && P !== 'clear', canPause: P === 'idle' && !s.paused && !s.ended, isPaused: s.paused, isDoneTimer: s.ended && P === 'idle',
      pause: () => this.confirmThen('pause'), resume: () => this.resume(false),
      log: s.log.slice(0, 4).map(x => ({ a: x.a, b: typeof x.b === 'number' ? this.when(x.b) : x.b })), hist: s.log.map(x => ({ a: x.a, b: typeof x.b === 'number' ? this.when(x.b) : x.b + (x.at === undefined ? '' : '. ' + this.when(x.at)) })), checkIn: () => this.checkIn(), success: () => this.success(), cancelCheck: () => this.back(), goHome: set({ a: 'home', edit: false, want: '' }), doneMsg: s.doneMsg,
      pinMsg: s.want ? 'This confirms it is you before we change your check-ins.' : P === 'silent' ? 'We need to be sure it is you before we stop this.' : active ? 'Your contacts have been alerted, so we need to be sure it is you.' : 'This confirms it is you.', dotsLabel: s.entry.length + ' of 4 digits entered',
      dots: [0, 1, 2, 3].map(i => ({ bg: i < s.entry.length ? '#0F5A56' : 'transparent' })),
      keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map(k => ({ t: k === 'del' ? '⌫' : k, l: k === 'del' ? 'Delete' : k === 'C' ? 'Clear' : k, hit: k === 'C' ? set({ entry: '' }) : () => this.key(k) })),
      faceMsg: s.faceBad ? "We couldn't recognise you. Try again or use your PIN." : 'Hold still for a moment.', faceFail: set({ faceBad: true }), usePin: set({ a: 'pin', entry: '', pinBad: false }),
      clock: Math.floor(s.left / 60) + ':' + String(s.left % 60).padStart(2, '0'), nextName: list[0] || 'your contact', lateText: P === 'text', alarmLook: 'screen night' + (P === 'text' ? ' last' : ''), sosOn: !!s.sos, missed: !s.sos, ringing: !s.silent, silence: set({ silent: true }),
      soundMsg: s.silent ? 'The sound is off, but the timer is still running.' : 'Alarm ringing', lateHead: P === 'alert' ? s.turn + ' has been alerted' : s.turn + ' is trying to find you',
      alerted: s.told.map(n => ({ a: n, b: n !== s.turn ? 'Alerted' : P === 'alert' ? 'No answer yet' : s.upd || 'Handling it' })),
      msgs: s.box[W].map(m => ({ t: m.t, link: m.link && (m.go === 'invite' ? s.answer[W] !== 'yes' : active && told) && m.go !== 'hold' && m.go !== 'release' || m.go === 'hold' && P === 'silent' && s.stage === 'warn' || m.go === 'release' && P === 'silent' && s.stage === 'released' ? m.link : '', open: () => { if (m.go === 'alert') openAlert(); this.setState({ c: m.go, openNote: '' }); }, via: m.via === 'app' ? 'App notification' : m.via === 'own' ? 'Text from Alex\'s own phone' : '', bg: m.hot ? '#FFEDBE' : '#E6EEEC' })).reverse(), noMsgs: !s.box[W].length,
      canReply: active && told && !mine, mine, nudged: P === 'nudge' && mine, handle: () => this.handle(W), safe: () => this.clear(W), cant: () => this.alertNext(),
      still: set({ phase: 'handling', c: 'alert' }), inbox: set({ c: 'inbox' }), openAlert, openScript: set({ c: 'script', called: false }), called: s.called, notCalled: !s.called, fakeCall: set({ called: true }),
      alertTag: mine ? 'You are handling this' : P === 'handling' || P === 'nudge' ? s.turn + ' is handling this' : 'Needs a response', alertMsg: mine ? 'Other contacts can see that you have taken this on.' : s.sos ? 'Alex pressed Get help now.' : 'We tried Alex several times and got no answer.',
facts: [{ a: s.sos ? 'Asked for help' : 'Missed', b: (s.sos && s.clock === s.dueAt ? 'Just now' : this.ago(s.clock - s.dueAt)) + ', at ' + this.clockText(s.dueAt) }, { a: 'Last check-in', b: this.when(s.last) }, { a: 'Last location', b: s.perm.place ? 'Newtown, at last check-in' : 'Not shared' }, { a: 'Phone', b: s.sos ? 'Online, battery 54%' : 'Last online ' + this.clockText(s.dueAt - 20) + ', battery 4%' }, { a: 'Address', b: s.addr || 'Not given' }, { a: 'Medical notes', b: s.med || 'Not given' }, { a: 'Getting in', b: s.acc || 'Not given' }, { a: 'Needs care', b: s.care || 'Not given' }].concat(s.sched === 'once' && s.trip ? [{ a: 'Trip', b: s.trip }] : this.timed() && s.timer.text ? [{ a: 'Trip', b: s.timer.text + (s.timer.more ? '. ' + s.timer.more : '') }] : [])
    };
  }
}
