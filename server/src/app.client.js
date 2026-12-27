const $ = id => document.getElementById(id), MIN = 60000;
const DEMO = 'https://8zz29tvzck-spec.github.io/safety-check-in/';
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let d = null, skew = 0, busy = false, form = {}, pushOn = null, urgent = '';
const now = () => Date.now() + skew;

// Building blocks
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el[k.toLowerCase()] = v; else if (k === 'value' || k === 'checked') el[k] = v; else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x || x === 0));
  return el;
}
const H = t => h('h1', { tabindex: -1 }, t), P = (...t) => h('p', { cls: 'quiet' }, t), T = (...t) => h('p', null, t), lab = t => h('h2', null, t), gap = () => h('div', { cls: 'gap' });
const btn = (t, onClick, cls) => h('button', { type: 'button', onClick, cls }, t), link = (t, to) => btn(t, () => go(to), 'link');
const box = (cls, ...kids) => h('div', { cls: `box ${cls}` }, kids), rows = (list, how = '') => h('dl', { cls: `rows ${how}` }, list.map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b))));
const card = (t, sub, onClick, extra = {}) => h('button', { type: 'button', cls: 'card', onClick, ...extra }, t, sub && h('span', null, sub));
const pick = (list, value, set, cls = 'cards') => h('div', { cls }, list.map(([v, t, sub]) => { const on = v === value; return card((on ? '\u2713 ' : '') + t, sub, () => { set(v); draw(); }, { 'aria-pressed': String(on) }); }));
const toggle = (t, sub, on, set) => h('button', { type: 'button', role: 'switch', cls: 'card switch', 'aria-checked': String(!!on), onClick: () => { set(!on); draw(); } }, h('b', null, t, sub && h('span', null, sub)), h('i', null, on ? 'On' : 'Off'));
const field = (t, key, props = {}, hint) => h('label', null, t, hint && h('span', null, hint), h(props.rows ? 'textarea' : 'input', { autocomplete: 'off', value: form[key] ?? '', onInput: e => { form[key] = e.target.value; }, ...props }));
const and = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;

// Dates are shown in the time zone the check-ins use
const fmt = (ms, o) => new Intl.DateTimeFormat('en-AU', { timeZone: d?.tz, ...o }).format(ms).replace(/\u202f/g, ' ');
const time = ms => fmt(ms, { hour: 'numeric', minute: '2-digit', hour12: true });
const dayOf = ms => fmt(ms, { year: 'numeric', month: 'numeric', day: 'numeric' });
const day = ms => { const t = now(), is = x => dayOf(ms) === dayOf(x); return is(t) ? 'Today' : is(t + 864e5) ? 'Tomorrow' : is(t - 864e5) ? 'Yesterday' : fmt(ms, { weekday: 'long', day: 'numeric', month: 'short' }); };
const when = ms => `${day(ms)}, ${time(ms)}`, low = t => /^(Today|Tomorrow|Yesterday)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
const clock = t => { const [a, b] = t.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'am' : 'pm'}`; };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], WEEK = [1, 2, 3, 4, 5, 6, 0];
const daysText = x => !x ? 'Every day' : x.join() === '1,2,3,4,5' ? 'Weekdays' : x.join() === '0,6' ? 'Weekends' : WEEK.filter(n => x.includes(n)).map(n => DAYS[n].slice(0, 3)).join(', ');
const planText = p => p.every ? `Every ${p.every} hours, from ${clock(p.time)}${p.quiet ? `. Quiet ${clock(p.quiet[0])} to ${clock(p.quiet[1])}` : ''}` : `${daysText(p.days)} at ${clock(p.time)}`;

async function api(name, body) {
  let res;
  try { res = await fetch(`/api/${name}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw new Error('No connection. The server did not get that, and nothing has changed. Try again.'); }
  const out = await res.json().catch(() => ({ error: 'The server had a problem. Try again.' }));
  if (out.setup) { d = null; draw('setup'); throw new Error(''); }
  if (out.error) throw new Error(out.error);
  return out;
}
const say = (text = '', wrong = '') => { $('said').textContent = text; $('problem').textContent = wrong; delete $('problem').dataset.offline; };
const askPin = () => new Promise(done => {
  const dialog = $('pinBox'), f = $('pinForm'); let value = null;
  f.reset(); f.onsubmit = e => { e.preventDefault(); value = f.pin.value; dialog.close(); }; $('pinNo').onclick = () => dialog.close();
  dialog.onclose = () => done(value); dialog.showModal(); f.pin.focus();
});
// Sends a change to the server. The screen moves on only after the server confirms it.
async function send(name, body, said, to) {
  if (busy) return;
  busy = true; say(); document.body.classList.add('busy');
  try {
    let out = await api(name, body);
    if (out.needsPin) { const pin = await askPin(); if (!pin) return; out = await api(name, { ...body, pin }); }
    take(out); if (to != null) go(to, true); else draw(); say(said); scrollTo(0, 0);
    return true;
  } catch (e) { say('', e.message); $('problem').scrollIntoView({ block: 'center' }); } finally { busy = false; document.body.classList.remove('busy'); }
}
const act = (action, extra, said, to = '') => send('act', { action, ...extra }, said, to);
const urgentKey = x => [x.main, x.timer].map(t => t && (t.live || ['late', 'last'].includes(t.phase)) ? 1 : 0).join('');
function take(out) { d = out; skew = out.now - Date.now(); urgent = urgentKey(out); document.documentElement.classList.toggle('large', localStorage.large === '1'); }

const here = () => decodeURIComponent(location.hash.slice(1));
function go(to, replace) { form = {}; if (here() === to) { draw(); focusTop(); return; } if (replace) { history.replaceState(null, '', to ? `#${to}` : '/'); draw(); focusTop(); } else location.hash = to; }
function focusTop() { scrollTo(0, 0); $('screen').querySelector('h1')?.focus({ preventScroll: true }); }

const checkIn = () => { const wasLive = d.main.live || d.timer?.live, told = and([...new Set([...d.main.told, ...(d.timer?.told || [])].map(t => t.name))]); act('checkIn', {}, '', 'done').then(ok => { if (ok) { form.told = wasLive ? told : ''; draw(); } }); };
// Opens the phone's own Messages app. The user chooses who gets it and taps Send.
const ownText = () => { location.href = `sms:?&body=${encodeURIComponent('TEST from my check-in app: I need help. Please call me now.')}`; };
const cover = first => `If you miss it, we alert ${first}${d.contacts.length > 1 ? ` first, then ${and(d.contacts.slice(1).map(c => c.name))}` : ''}.`;
const firstHow = c => c.app ? `notify ${c.name} in the app, then text if it isn't opened in ${d.timing.textAfter} minutes` : `text ${c.name}`;
const names = { handling: 'Handling it', cant: 'Can\'t help', opened: 'Opened the alert', told: 'Alerted' };

const screens = {
  install: () => [H('Add this to your Home Screen'), P('iPhone only allows notifications for apps on the Home Screen.'), h('ol', null, ['Tap the Share button in Safari.', 'Choose Add to Home Screen, then Add.', 'Open Check-in test from your Home Screen.'].map(t => h('li', null, t))), P('Enter your setup code there, not here.')],
  setup: () => {
    form.time ??= '09:00'; form.grace ??= 30;
    return [H('Set up your test'), P('Every message comes to this phone only, including the ones your contacts would get. Your pretend contacts are Kim and Jordan.'),
      h('form', { onSubmit: async e => { e.preventDefault(); say(); try { await api('setup', { ...form, grace: String(form.grace), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); take(await api('status')); go('', true); draw(); focusTop(); } catch (x) { say('', x.message); scrollTo(0, 0); } } },
        field('Setup code', 'code', { required: true, autocapitalize: 'characters', spellcheck: 'false' }), field('Your first name', 'name', { required: true, maxlength: 30 }), field('Check in every day by', 'time', { type: 'time', required: true }),
        lab('Time to respond before contacts are alerted'), graces(), field('PIN', 'pin', { type: 'password', inputmode: 'numeric', pattern: '[0-9]{4,6}', required: true }, '4 to 6 digits. You need it to check in once contacts are alerted.'), h('button', { cls: 'main' }, 'Set up'))];
  },
  '': () => {
    const t = [d.main, d.timer].find(x => x?.live) || [d.main, d.timer].find(x => x && ['late', 'last'].includes(x.phase));
    return t ? (t.live ? alertScreen(t) : alarmScreen(t)) : homeScreen();
  },
  done: () => [gap(), h('div', { cls: 'tick', 'aria-hidden': 'true' }, '\u2713'), h('div', { cls: 'centre' }, H('You\'re checked in'), P(form.told ? `We told ${form.told} that you are safe. ` : '', d.main.phase === 'paused' ? 'Check-ins are paused.' : `Your next check-in is ${low(when(d.main.due))}.`), d.timer && P(`Your timer still ends ${low(when(d.timer.due))}.`)), gap(), btn('Done', () => go('', true), 'main'), btn('Leave a note for contacts', () => go('note', true))],
  note: () => { form.text ??= d.details.note?.text || ''; return [H('Leave a note'), P('Say where you are or what you are doing. Contacts see it only if you miss your next check-in or ask for help. Your next check-in deletes it.'), field('Your note', 'text', { rows: 4, maxlength: 300 }), btn('Save note', () => send('note', { text: form.text }, form.text.trim() ? 'Note saved.' : 'Note removed.', ''), 'main'), btn('Cancel', () => go(''))]; },
  timer: () => {
    form.minutes ??= 60;
    const saved = d.details.saved || [], use = [[30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']];
    return [H('Start a timer'), P('For a walk, a date or the trip home. Your usual check-ins keep going.'),
      saved.length > 0 && [lab('Your saved timers'), h('div', { cls: 'cards' }, saved.map(s => h('div', { cls: 'pair' }, card(s.name, use.find(u => u[0] === s.minutes)?.[1], () => { form = { minutes: s.minutes, plan: s.name, more: s.more }; draw(); }), btn('Delete', () => send('forgetTimer', { name: s.name }, 'Saved timer deleted.'), 'link')))), lab('Or set a new one')],
      pick(use.map(([m, t]) => [m, t, `Ends ${low(when(now() + m * MIN))}`]), form.minutes, v => { form.minutes = v; }), field('Where are you going, and who with?', 'plan', { maxlength: 200 }), field('Route, car or anything else (optional)', 'more', { maxlength: 300 }),
      P('Contacts see this only if you don\'t end the timer or answer the warning.'), toggle('Save for next time', 'Needs a place or name above', form.keep, v => { form.keep = v; }), btn('Start timer', () => act('startTimer', { minutes: form.minutes, plan: form.plan, more: form.more, keep: form.keep }, 'Timer started.'), 'main'), btn('Cancel', () => go(''))];
  },
  more: () => {
    form.minutes ??= 60; const base = d.main.base || d.main.due;
    const choices = [[30, '30 minutes later'], [60, '1 hour later'], [120, '2 hours later']].filter(([m]) => base + m * MIN > now());
    return [H('Need more time?'), P('Move this one check-in. The ones after it stay the same.'), pick(choices.map(([m, t]) => [m, t, when(base + m * MIN)]), form.minutes, v => { form.minutes = v; }), T('If you miss the new time, your contacts are alerted as usual.'), btn('Save the new time', () => act('postpone', { minutes: form.minutes }, 'Check-in moved.'), 'main'), btn('Cancel', () => go(''))];
  },
  pause: () => { form.hours ??= 24; return [H('Pause check-ins?'), T('Nobody will be alerted if something happens while you are paused.', d.timer ? ' Your timer keeps running.' : ''), pick([[4, '4 hours'], [24, '24 hours'], [72, '3 days']].map(([v, t]) => [v, t, `Until ${low(when(now() + v * 60 * MIN))}`]), form.hours, v => { form.hours = v; }), toggle('Tell my contacts', '', form.tell, v => { form.tell = v; }), btn('Pause check-ins', () => act('pause', { hours: form.hours, tell: !!form.tell }, 'Check-ins are paused.'), 'main orange'), btn('Keep checking in', () => go(''))]; },
  help: () => [H('Alert your contacts now?'), T(`We will ${firstHow(d.contacts[0])}.`, d.contacts[1] ? ` If there is no answer, we try ${and(d.contacts.slice(1).map(c => c.name))}.` : ''), box('blue', lab('This is a test'), T('The messages come to this phone, marked TEST. Nobody else is told.')), box('peach', lab('In immediate danger?'), T('Call 000 yourself. This app does not contact police.')), btn('Yes, alert them now', () => act('sos', {}, 'Your contacts are being alerted.'), 'main orange tall'), btn('Text from my own phone', ownText), P('This opens Messages. Nothing goes until you choose who and tap Send.'), btn('Cancel', () => go(''))],
  steps: () => {
    const t = d.main, g = d.plan.grace, a = d.timing, at = m => time(t.due + m * MIN);
    if (t.quick) return [H('The quick test'), P('It runs every step in about seven minutes, using shorter gaps.'), btn('Done', () => go(''), 'main')];
    return [H('If you miss your check-in'), P('Check in at any point and everything stops.'),
      rows([[at(-a.remindBefore), 'Your phone reminds you.'], [at(0), 'You get a notification asking if you are OK.'], [at(g - a.lastWarningBefore), 'You get a last warning.'], ...d.contacts.map((c, i) => [at(g + i * a.nextContactAfter), `${i ? 'If there is no answer, we' : 'We'} ${firstHow(c)}.`])], 'side'),
      box('peach', lab('The app never calls 000'), T('Your contacts decide whether to call. If you are in danger, call 000 yourself if you can.')), btn('Done', () => go(''), 'main')];
  },
  history: () => [H('Activity'), P('Only you can see this.'), d.events.length ? rows(d.events.map(e => [e.text, when(e.at)])) : P('Nothing yet.'), btn('Done', () => go(''), 'main')],
  messages: () => [H('Test messages'), P('Everything sent so far. Tap a contact\'s message to see what they would see.'), h('ul', { cls: 'log' }, d.messages.length ? d.messages.map(m => h('li', null, m.link !== '/' ? h('a', { href: m.link }, m.title) : h('b', null, m.title), T(m.body), P(sent(m)))) : h('li', null, 'No messages yet.')), btn('Done', () => go(''), 'main')],
  settings: () => [H('Settings'), h('div', { cls: 'cards' },
    card('Schedule', planText(d.plan), () => go('schedule')), card('Check-in method and PIN', d.plan.method === 'pin' ? 'PIN' : 'One tap', () => go('method')), card('Pretend contacts', and(d.contacts.map(c => c.name)), () => go('contacts')),
    card('Emergency details', ['addr', 'med', 'access', 'care'].some(k => d.details[k]) ? 'Added' : 'Not added yet', () => go('details')), card('Notifications', pushOn ? 'On' : 'Off', () => go('notifications')), card('Run a quick test', 'Every step in about seven minutes', () => go('quick')), card('Test messages', 'What you and your contacts were sent', () => go('messages')), card('What isn\'t connected yet', 'Texts, calls, files and more', () => go('real')),
    toggle('Larger text', 'Makes everything in this app bigger', localStorage.large === '1', v => { localStorage.large = v ? '1' : ''; document.documentElement.classList.toggle('large', v); })), btn('Done', () => go(''), 'main')],
  schedule: () => {
    const p = d.plan; form.mode ??= p.every ? 'hours' : 'daily'; form.time ??= p.time; form.grace ??= p.grace; form.every ??= p.every || 12; form.days ??= p.days || [0, 1, 2, 3, 4, 5, 6]; form.isQuiet ??= !!p.quiet; form.from ??= p.quiet?.[0] || '22:00'; form.to ??= p.quiet?.[1] || '07:00';
    const hours = form.mode === 'hours';
    return [H('Schedule'), pick([['daily', 'Once a day', 'Choose the time and the days'], ['hours', 'Every few hours', 'With quiet hours if you want them']], form.mode, v => { form.mode = v; }), field(hours ? 'Starting from' : 'Check in by', 'time', { type: 'time', required: true }),
      hours ? [lab('Repeat every'), pick([4, 6, 8, 12].map(n => [n, `${n} hours`]), form.every, v => { form.every = v; }, 'chips four'), toggle('Quiet hours', 'No check-ins while you sleep', form.isQuiet, v => { form.isQuiet = v; }), form.isQuiet && [h('div', { cls: 'two' }, field('From', 'from', { type: 'time' }), field('Until', 'to', { type: 'time' })), P('Nobody will be alerted for a check-in during these hours.')]]
        : [lab('On these days'), h('div', { cls: 'days', role: 'group', 'aria-label': 'Days to check in' }, WEEK.map(n => { const on = form.days.includes(n); return h('button', { type: 'button', 'aria-pressed': String(on), 'aria-label': DAYS[n], onClick: () => { form.days = on ? form.days.filter(x => x !== n) : [...form.days, n].sort(); draw(); } }, DAYS[n][0]); })), form.days.length < 7 && P('Nobody will be alerted on the days you leave out.')],
      lab('Time to respond before contacts are alerted'), graces(), btn('Save', () => act('settings', { time: form.time, grace: form.grace, ...(hours ? { every: form.every, quiet: form.isQuiet ? [form.from, form.to] : null } : { days: form.days }) }, 'Schedule saved.', 'settings'), 'main'), btn('Cancel', () => go('settings'))];
  },
  method: () => { form.method ??= d.plan.method; return [H('How will you check in?'), pick([['tap', 'One tap', 'Quickest'], ['pin', 'PIN', 'Every check-in, and to move one or end a timer']], form.method, v => { form.method = v; }), P('Once contacts are alerted, checking in always needs your PIN. So does pausing or changing your settings. Face ID needs the App Store version.'), btn('Save', () => act('method', { method: form.method }, 'Check-in method saved.', 'settings'), 'main'), lab('Change your PIN'), field('Current PIN', 'pin', { type: 'password', inputmode: 'numeric' }), field('New PIN', 'next', { type: 'password', inputmode: 'numeric' }, '4 to 6 digits'), btn('Change PIN', () => send('pin', { pin: form.pin, next: form.next }, 'PIN changed.', 'settings')), btn('Cancel', () => go('settings'))]; },
  contacts: () => {
    form.list ??= d.contacts.map(c => ({ ...c })); const l = form.list;
    return [H('Pretend contacts'), box('blue', T('These people aren\'t real yet. Their messages come to this phone, marked TEST. Inviting real people comes later.')), P('We alert them in this order.'),
      l.map((c, i) => h('div', { cls: 'person' }, h('label', null, `Contact ${i + 1}`, h('input', { value: c.name, maxlength: 20, autocomplete: 'off', onInput: e => { c.name = e.target.value; } })), toggle('Has the app', c.app ? 'Gets a notification first, then a text' : 'Gets texts only', c.app, v => { c.app = v; }), h('div', { cls: 'two' }, i > 0 && btn('Alert sooner', () => { l.splice(i - 1, 0, l.splice(i, 1)[0]); draw(); }), l.length > 1 && btn('Remove', () => { l.splice(i, 1); draw(); })))),
      l.length < 3 && btn('Add a pretend contact', () => { l.push({ name: '', app: false }); draw(); }), btn('Save', () => act('contacts', { list: l }, 'Contacts saved.', 'settings'), 'main'), btn('Cancel', () => go('settings'))];
  },
  details: () => { for (const k of ['addr', 'med', 'access', 'care']) form[k] ??= d.details[k] || ''; return [H('Emergency details'), P('Contacts see these only during an alert. You can leave any of them blank. They are encrypted before they are saved.'), field('Home address', 'addr', { maxlength: 160 }), field('Medical notes', 'med', { rows: 3, maxlength: 300 }), field('Getting in', 'access', { maxlength: 200 }, 'Such as where a spare key is, or who can let someone in'), field('People or pets who need care', 'care', { rows: 3, maxlength: 300 }), P('For this test, made-up details are fine.'), btn('Save', () => send('details', { addr: form.addr, med: form.med, access: form.access, care: form.care }, 'Details saved.', 'settings'), 'main'), btn('Cancel', () => go('settings'))]; },
  notifications: () => [H('Notifications'), pushOn ? [T('Notifications are on for this phone.'), P('A missed check-in shows as a normal notification. A Home Screen app can\'t ring when your iPhone is on silent, and Focus can hide it. The App Store version can use a real alarm.')] : pushBox(), btn('Done', () => go('settings'), 'main')],
  quick: () => [H('Run a quick test'), P('This runs a missed check-in with short gaps. Leave the messages unopened and lock your phone to see every step. You can stop it at any time by checking in.'), P('Your usual schedule starts again afterwards.'), btn('Start the quick test', () => act('quickTest', {}, 'Quick test started. The first message comes in about a minute.'), 'main'), btn('Cancel', () => go('settings'))],
  real: () => [H('What isn\'t connected yet'), P('Check-ins, timers, warnings and the alert steps are real, and run on a server even when your phone is off.'), rows([
    ['Texts and calls', 'They arrive here as notifications marked TEST, until you approve a provider.'], ['Real contacts', 'They will need to accept an invitation first.'], ['Loud alarm', 'Needs the App Store version. For now you get a normal notification.'], ['Files, messages and email', 'Real storage waits until after the trial and a security test.'], ['Check in by text', 'Needs the text provider. This app needs internet to check in.'], ['"Are you OK?" requests', 'Need contacts to have their own sign-in.'], ['Face ID, location and battery', 'Not built yet.'], ['Voice notes, and parent and child', 'Planned for a later release.']], 'stack'),
    T('You can try these with made-up people in the ', h('a', { href: DEMO, target: '_blank', rel: 'noopener' }, 'demonstration'), '. Nothing there is sent or connected to this app.'), btn('Done', () => go(''), 'main')]
};
const graces = () => pick([[15, '15 min'], [30, '30 min'], [60, '1 hour']], +form.grace, v => { form.grace = v; }, 'chips');
const sent = m => m.status === 'sent' ? `Sent ${low(when(m.sent_at))}` : m.status === 'failed' ? 'Could not be sent' : m.tries ? `Not sent yet, tried ${m.tries} ${m.tries === 1 ? 'time' : 'times'}. Still trying` : 'Sending';
const pushCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushBox = () => { const blocked = pushCan() && Notification.permission === 'denied'; return box('peach', lab('Notifications are off'), T(!pushCan() ? 'This browser can\'t receive the messages. Open the app from your Home Screen.' : blocked ? 'Turn them on for Check-in test in your phone\'s Settings.' : 'No warning or test message can reach you.'), pushCan() && !blocked && btn('Turn on notifications', turnOn, 'main orange')); };
const staleBox = () => d.lastRun && now() - d.lastRun > 200000 && box('peach', lab('The timer has stopped'), T('The server has not run its checks for a few minutes. Don\'t rely on this test until this message goes.'));

function homeScreen() {
  const m = d.main, t = d.timer, paused = m.phase === 'paused', soon = m.phase === 'reminded';
  return [staleBox(), pushOn === false && pushBox(),
    h('p', { cls: `tag${paused || soon ? ' peach' : ''}` }, m.quick ? 'Quick test running' : paused ? 'Paused' : soon ? 'Check in now' : 'Check-ins on'),
    h('div', null, P(paused ? 'Check-ins start again' : m.moved ? 'Next check-in, moved' : 'Next check-in'), H(when(paused ? m.pausedUntil : m.due))),
    h('div', null, T(paused ? `Nobody will be alerted until then. The next check-in after that is ${low(when(m.nextDue))}.` : cover(m.first)), !paused && link('See what happens', 'steps')),
    t && box('blue', lab(`Timer ends at ${time(t.due)}`), t.plan && T(t.plan), btn('End the timer', () => act('endTimer', {}, 'Timer ended. Good to know you\'re OK.'), 'main'), btn('Add 30 minutes', () => act('addTime', {}, 'Timer extended.'))),
    d.details.note && box('blue', lab('Your note for contacts'), T(d.details.note.text), link('Change', 'note')),
    paused ? btn('Resume check-ins', () => act('resume', {}, 'Check-ins are back on.'), 'main') : [h('button', { type: 'button', cls: 'ok', onClick: checkIn }, 'I\'m OK'), m.phase === 'wait' && h('p', { cls: 'quiet centre' }, m.quick ? 'Leave it unanswered to see each step.' : 'You can tap any time. Your next check-in stays the same.')],
    btn('Get help now', () => go('help'), 'help'), !t && !m.quick && btn('Start a timer', () => go('timer')),
    !paused && !m.quick && h('div', { cls: 'two' }, btn('More time', () => go('more')), btn('Pause', () => go('pause'))),
    btn(['Files and messages ', h('small', null, 'Not connected yet')], () => go('real')), btn('Settings', () => go('settings')),
    lab('Recent activity'), rows(d.events.slice(0, 4).map(e => [e.text, when(e.at)])), btn('See all activity', () => go('history'))];
}
const left = t => { const s = Math.max(0, Math.ceil((t.alertAt - now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function alarmScreen(t) {
  const over = now() >= t.alertAt;
  return [T(t === d.timer ? 'Your timer ended' : 'You missed a check-in'), H('Are you OK?'), gap(), h('div', { cls: 'centre', role: 'timer' }, h('div', { id: 'count', 'data-over': String(over) }, over ? 'Now' : left(t)), T(over ? `${t.first} is about to be alerted` : `until ${t.first} is alerted`)), gap(),
    btn('I\'m OK, check in', checkIn, 'main white tall'), btn('Get help now', () => go('help'), 'clear'), !t.quick && t === d.main && btn('I need more time', () => go('more'), 'clear'), T('Due ', low(when(t.due)), '. This test can\'t sound an alarm on a locked iPhone.')];
}
function alertScreen(t) {
  return [h('p', { cls: 'tag orange' }, 'Alert active'), H(t.handler ? `${t.handler} is handling it` : `${and(t.told.map(x => x.name))} ${t.told.length > 1 ? 'have' : 'has'} been alerted`), P('Check in now with your PIN and we will tell everyone you are safe.'), rows(t.told.map(x => [x.name, names[x.state]])),
    box('blue', T('This is a test. Your pretend contacts\' messages came to this phone.'), link('See their messages', 'messages')), btn('I\'m OK, check in', checkIn, 'main tall'), t.sos && btn('Text from my own phone', ownText), box('peach', T('In immediate danger, call 000 yourself. This app does not contact police.'))];
}

function draw(forced) {
  let name = forced || (d ? here() : 'setup');
  if (name === 'setup' && iOS && !installed) name = 'install';
  if (d && (name === 'setup' || !Object.hasOwn(screens, name))) name = '';
  const at = document.activeElement?.id || '', y = scrollY, root = $('screen');
  root.replaceChildren(...screens[name]().flat(9).filter(Boolean));
  document.body.className = document.body.classList.contains('busy') ? 'busy' : '';
  document.body.classList.toggle('alarm', name === '' && !!d && !d.main.live && !d.timer?.live && urgent.includes('1'));
  if (at && at !== 'screen') $(at)?.focus(); scrollTo(0, y);
}
async function readPush() {
  const sub = pushCan() && Notification.permission === 'granted' ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null, on = !!sub && d.phones > 0;
  if (on !== pushOn) { pushOn = on; if (['', 'settings', 'notifications'].includes(here())) draw(); }
}
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function turnOn() {
  say();
  try {
    if (await Notification.requestPermission() === 'granted') {
      const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes((await api('status')).key) });
      take(await api('subscribe', sub.toJSON())); await readPush(); draw(); say('Notifications are on.');
    } else draw();
  } catch (e) { say('', `Notifications could not be turned on. ${e.message}`); }
}

const LIVE = ['', 'messages', 'history'], shape = x => JSON.stringify({ ...x, now: 0, lastRun: 0, key: 0 });
async function refresh() {
  if (busy || document.hidden) return;
  try {
    const out = await api('status'); if (busy) return;
    const first = !d, changed = first || shape(out) !== shape(d), alarmed = (first || urgentKey(out) !== urgent) && urgentKey(out).includes('1');
    take(out);
    if ($('problem').dataset.offline) say();
    if (alarmed && here() !== 'help') { go('', true); draw(); focusTop(); } else if (first || (changed && LIVE.includes(here()))) draw();
    readPush();
  } catch (e) { if (e.message) { if (!d) $('screen').replaceChildren(T(e.message), btn('Try again', refresh, 'main')); else { say('', 'No connection. What you see may be out of date.'); $('problem').dataset.offline = '1'; } } }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
  navigator.serviceWorker.addEventListener('message', e => { const to = e.data?.open; if (!to) return; if (new URL(to).pathname === '/') { go('', true); refresh(); } else location.href = to; });
}
addEventListener('hashchange', () => { say(); form = {}; if (d) { draw(); focusTop(); } });
document.addEventListener('visibilitychange', refresh);
setInterval(() => { if (d) refresh(); }, 10000);
setInterval(() => { const c = $('count'); if (!c || !d || c.dataset.over === 'true') return; const t = [d.main, d.timer].find(x => x && ['late', 'last'].includes(x.phase)); if (!t) return; if (now() >= t.alertAt) draw(); else c.textContent = left(t); }, 1000);
refresh();
