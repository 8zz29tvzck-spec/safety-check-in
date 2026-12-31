import { unb64 as bytes } from '../secrets.js';
import { $, call, sizeText } from './shared.js';

const MIN = 60000;
const DEMO = 'https://8zz29tvzck-spec.github.io/safety-check-in/';
const iOS =
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let unsure = false; // The last change may or may not have reached the server.
let d = null,
  skew = 0,
  busy = false,
  form = {},
  pushOn = null,
  urgent = '';
// An invitation link opens /join#CODE. The code is kept for this tab only, then taken out of the address.
if (location.pathname === '/join') {
  sessionStorage.join = location.hash.slice(1);
  history.replaceState(null, '', '/');
}
let joinCode = sessionStorage.join || '',
  newCode = '',
  invited = null;
const useJoin = () => {
  const c = joinCode;
  joinCode = '';
  delete sessionStorage.join;
  return c;
};
const now = () => Date.now() + skew;
sizeText();

// Building blocks
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el[k.toLowerCase()] = v;
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x || x === 0));
  return el;
}
const H = t => h('h1', { tabindex: -1 }, t),
  P = (...t) => h('p', { cls: 'quiet' }, t),
  T = (...t) => h('p', null, t),
  lab = t => h('h2', null, t),
  gap = () => h('div', { cls: 'gap' });
const btn = (t, onClick, cls) => h('button', { type: 'button', onClick, cls }, t),
  link = (t, to) => btn(t, () => go(to), 'link');
const box = (cls, ...kids) => h('div', { cls: `box ${cls}` }, kids),
  rows = (list, how = '') =>
    h(
      'dl',
      { cls: `rows ${how}` },
      list.map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))
    );
const card = (t, sub, onClick, extra = {}) =>
  h('button', { type: 'button', cls: 'card', onClick, ...extra }, t, sub && h('span', null, sub));
const pick = (list, value, set, cls = 'cards') =>
  h(
    'div',
    { cls },
    list.map(([v, t, sub]) => {
      const on = v === value;
      return card(
        (on ? '\u2713 ' : '') + t,
        sub,
        () => {
          set(v);
          draw();
        },
        { 'aria-pressed': String(on) }
      );
    })
  );
const toggle = (t, sub, on, set) =>
  h(
    'button',
    {
      type: 'button',
      role: 'switch',
      cls: 'card switch',
      'aria-checked': String(!!on),
      onClick: () => {
        set(!on);
        draw();
      }
    },
    h('b', null, t, sub && h('span', null, sub)),
    h('i', null, on ? 'On' : 'Off')
  );
const field = (t, key, props = {}, hint) =>
  h(
    'label',
    null,
    t,
    hint && h('span', null, hint),
    h(props.rows ? 'textarea' : 'input', {
      autocomplete: 'off',
      value: form[key] ?? '',
      onInput: e => {
        form[key] = e.target.value;
      },
      ...props
    })
  );
// Drawings. These are fixed text, so nothing a person typed is ever read as HTML.
const svg = (cls, box, inner) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
};
const ICONS = {
  home: '<path d="M4 11.5 12 5l8 6.5V20h-5.500v-5h-5v5H4z"/>',
  contacts:
    '<circle cx="9" cy="9" r="3.500"/><path d="M2.500 19.500c.6-3.600 3-5.500 6.500-5.500s5.900 1.900 6.500 5.500M15.500 6a3.300 3.300 0 0 1 0 6.200M18 14.600c2 .8 3.200 2.500 3.500 4.900"/>',
  history: '<path d="M8.500 6.500H20M8.500 12H20M8.500 17.500H20M4 6.500h.1M4 12h.1M4 17.500h.1"/>',
  settings:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.200"/><circle cx="9" cy="17" r="2.200"/>',
  timer: '<circle cx="12" cy="13.500" r="7"/><path d="M12 9.800v3.700l2.300 1.600M9.500 3.500h5"/>',
  more: '<path d="M5 12h13M13 7l5 5-5 5"/>',
  pause: '<path d="M9 6v12M15 6v12"/>'
};
const icon = n => svg('icon', '0 0 24 24', ICONS[n]);
const fan = () =>
  svg(
    'fan',
    '0 0 220 110',
    '<path d="M62 108a48 48 0 0 1 96 0M110 60V4M76 74 35 33M144 74l41-41M63 98 6 82M157 98l57-16M0 108h220"/>'
  );
const roof = () => svg('roof', '0 0 390 60', '<path d="M0 60V52L195 2l195 50v8z"/>');
const sky = (...kids) => h('div', { cls: 'sky' }, kids),
  wall = (...kids) => h('div', { cls: 'wall' }, kids),
  body = (...kids) => h('div', { cls: 'body' }, kids);
// The house, with a door that is lit when all is well. The app never shows a lit door during an alert.
const porch = tick => [
  roof(),
  wall(
    h(
      'div',
      { cls: `door small${tick ? ' lit' : ''}` },
      fan(),
      tick && svg('tick', '0 0 24 24', '<path d="M5 13l4.500 4.500L19 7.500"/>')
    )
  )
];
const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

// Dates are shown in the time zone the check-ins use
const fmt = (ms, o) => new Intl.DateTimeFormat('en-AU', { timeZone: d?.tz, ...o }).format(ms).replace(/\u202f/g, ' ');
const time = ms => fmt(ms, { hour: 'numeric', minute: '2-digit', hour12: true });
const dayOf = ms => fmt(ms, { year: 'numeric', month: 'numeric', day: 'numeric' });
const day = ms => {
  const t = now(),
    is = x => dayOf(ms) === dayOf(x);
  return is(t)
    ? 'Today'
    : is(t + 864e5)
      ? 'Tomorrow'
      : is(t - 864e5)
        ? 'Yesterday'
        : fmt(ms, { weekday: 'long', day: 'numeric', month: 'short' });
};
const when = ms => `${day(ms)}, ${time(ms)}`,
  low = t => (/^(Today|Tomorrow|Yesterday)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
const clock = t => {
  const [a, b] = t.split(':').map(Number);
  return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'am' : 'pm'}`;
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  WEEK = [1, 2, 3, 4, 5, 6, 0];
const daysText = x =>
  !x
    ? 'Every day'
    : x.join() === '1,2,3,4,5'
      ? 'Weekdays'
      : x.join() === '0,6'
        ? 'Weekends'
        : WEEK.filter(n => x.includes(n))
            .map(n => DAYS[n].slice(0, 3))
            .join(', ');
const planText = p =>
  p.every
    ? `Every ${p.every} hours, from ${clock(p.time)}${p.quiet ? `. Quiet ${clock(p.quiet[0])} to ${clock(p.quiet[1])}` : ''}`
    : `${daysText(p.days)} at ${clock(p.time)}`;

// Asks up to three times. The key lets the server recognise a repeat, so nothing happens twice.
async function actOnce(body) {
  for (let i = 1; ; i++)
    try {
      return await api('act', body);
    } catch (e) {
      if (!e.lost || i === 3) throw e;
      $('said').textContent = 'No answer yet. Checking if that went through.';
      await new Promise(r => setTimeout(r, i * 1000));
    }
}
let unanswered = { what: '', key: '' };
function keyFor(body) {
  const what = JSON.stringify(body);
  if (unanswered.what !== what) unanswered = { what, key: crypto.randomUUID() };
  return unanswered.key;
}
async function api(name, body) {
  const out = await call(name, body);
  if (out.setup) {
    d = null;
    draw('setup');
    throw new Error('');
  }
  if (out.error) throw new Error(out.error);
  return out;
}
const say = (text = '', wrong = '') => {
  $('said').textContent = text;
  $('problem').textContent = wrong;
  delete $('problem').dataset.offline;
};
const askPin = () =>
  new Promise(done => {
    const dialog = $('pinBox'),
      f = $('pinForm');
    let value = null;
    f.reset();
    f.onsubmit = e => {
      e.preventDefault();
      value = f.pin.value;
      dialog.close();
    };
    $('pinNo').onclick = () => dialog.close();
    dialog.onclose = () => done(value);
    dialog.showModal();
    f.pin.focus();
  });
// Sends a change to the server. The screen moves on only after the server confirms it.
async function send(name, body, said, to) {
  if (busy) return;
  busy = true;
  say();
  document.body.classList.add('busy');
  try {
    const once = name === 'act',
      full = once ? { ...body, key: keyFor(body) } : body,
      call = b => (once ? actOnce(b) : api(name, b));
    let out = await call(full);
    if (out.needsPin) {
      const pin = await askPin();
      if (!pin) return;
      out = await call({ ...full, pin });
    }
    unanswered = { what: '', key: '' };
    take(out);
    if (to != null) go(to, true);
    else draw();
    say(said);
    scrollTo(0, 0);
    return true;
  } catch (e) {
    if (!e.lost) unanswered = { what: '', key: '' };
    unsure = !!e.lost && name === 'act';
    say(
      '',
      body.action === 'sos'
        ? `${e.message}${e.lost ? ' If you need help, call someone now, or 000 in an emergency.' : ''}`
        : e.message
    );
    $('problem').scrollIntoView({ block: 'center' });
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}
const act = (action, extra, said, to = '') => send('act', { action, ...extra }, said, to);
const urgentKey = x =>
  [x.main, x.timer].map(t => (t && (t.live || ['late', 'last'].includes(t.phase)) ? 1 : 0)).join('');
function take(out) {
  if (out.code) newCode = out.code;
  if (out.invited) invited = out.invited;
  d = out;
  skew = out.now - Date.now();
  urgent = urgentKey(out);
}

const here = () => decodeURIComponent(location.hash.slice(1));
function go(to, replace) {
  form = {};
  if (here() === to) {
    draw();
    focusTop();
    return;
  }
  if (replace) {
    history.replaceState(null, '', to ? `#${to}` : '/');
    draw();
    focusTop();
  } else location.hash = to;
}
function focusTop() {
  scrollTo(0, 0);
  $('screen').querySelector('h1')?.focus({ preventScroll: true });
}

const checkIn = () => {
  const wasLive = d.main.live || d.timer?.live,
    told = and([...new Set([...d.main.told, ...(d.timer?.told || [])].map(t => t.name))]);
  act('checkIn', {}, '', 'done').then(ok => {
    if (ok) {
      form.told = wasLive ? told : '';
      draw();
    }
  });
};
// Opens the phone's own Messages app. The user chooses who gets it and taps Send.
const ownText = () => {
  location.href = `sms:?&body=${encodeURIComponent('TEST from If I Go Quiet, my check-in app: I need help. Please call me now.')}`;
};
const cover = first =>
  first
    ? `If you miss it, we alert ${first}${d.contacts.length > 1 ? ` first, then ${and(d.contacts.slice(1).map(c => c.name))}` : ''}.`
    : 'If you miss it, nobody is told. You have no contacts yet.';
const firstHow = c =>
  c.user
    ? `notify ${c.name}, then again if it isn't opened in ${d.timing.textAfter} minutes`
    : c.app
      ? `notify ${c.name} in the app, then text if it isn't opened in ${d.timing.textAfter} minutes`
      : `text ${c.name}`;
const real = () => d.contacts.filter(c => c.user),
  pretend = () => d.contacts.filter(c => !c.user),
  unready = () => real().filter(c => !c.ready),
  isAre = l => `${and(l.map(c => c.name))} ${l.length > 1 ? 'are' : 'is'}`;
// Says who will really be told, so a test is never mistaken for a private one.
const whoIsReal = test =>
  box(
    real().length ? 'peach' : 'blue',
    lab(real().length ? `This goes to ${and(real().map(c => c.name))}` : 'Nobody else is told'),
    real().length > 0 &&
      T(
        `${test ? 'They get notifications on their own phone, marked TEST. Tell them first.' : 'They get a real alert on their own phone.'}`
      ),
    unready().length > 0 && T(`${isAre(unready())} not getting notifications, so call them instead.`),
    pretend().length > 0 && T(`${isAre(pretend())} pretend. Their messages come to this phone, marked TEST.`)
  );
const lookUp = async code => {
  say();
  try {
    const out = await api('lookup', { code });
    Object.assign(form, out, { code });
    draw();
    focusTop();
  } catch (e) {
    form.kind = '';
    draw();
    say('', e.message);
  }
};
const enter = e => {
  e.preventDefault();
  lookUp(form.code);
};
const codeForm = (label, button) =>
  h(
    'form',
    { onSubmit: enter },
    field(label, 'code', { required: true, autocapitalize: 'characters', spellcheck: 'false' }),
    h('button', { cls: 'main' }, button)
  );
const signUp = async e => {
  e.preventDefault();
  if (busy) return;
  if (form.kind !== 'person' && pinsDiffer('pin')) {
    say('', pinsDiffer('pin'));
    scrollTo(0, 0);
    return;
  }
  busy = true;
  say();
  const { again, show, tried, ...typed } = form;
  try {
    const out = await api('setup', {
      ...typed,
      grace: String(form.grace || ''),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone
    });
    newCode = out.code || '';
    useJoin();
    take(await api('status'));
    go(newCode ? 'code' : '', true);
    draw();
    focusTop();
    readPush();
  } catch (x) {
    say('', x.message);
    scrollTo(0, 0);
  } finally {
    busy = false;
  }
};
const pinInput = () => ({
    type: form.show ? 'text' : 'password',
    inputmode: 'numeric',
    pattern: '[0-9]{4,6}',
    required: true
  }),
  showPin = () =>
    btn(
      form.show ? 'Hide PIN' : 'Show PIN',
      () => {
        form.show = !form.show;
        draw();
      },
      'link'
    );
const pinField = (label, hint) => [field(label, 'pin', pinInput(), hint), showPin()];
// A new PIN is typed twice, because a slip here can't be put right later without it.
const newPin = (label, hint, key = 'pin') => [
    field(label, key, pinInput(), hint),
    field('Type the PIN again', 'again', pinInput()),
    showPin()
  ],
  pinsDiffer = key => form[key] !== form.again && 'The two PINs are different. Type them again.';
const invitation = (yes, no) => [
  H(`${form.from} wants you to be their safety contact`),
  P('You decide. Nothing is sent to you unless you accept.'),
  rows(
    [
      ['If something may be wrong', `You get a notification when ${form.from} misses a check-in or asks for help.`],
      [
        'What you do',
        `Try to reach them, then say what you found. You decide whether to call 000. This app never does.`
      ],
      ['What you see', 'Details they chose to share, such as an address. Only during an alert.'],
      [
        'What we keep about you',
        `Your first name, a PIN and what your phone needs to receive notifications. ${form.from} sees your name, your replies and whether your notifications are on.`
      ],
      ['Changing your mind', 'You can stop at any time in the app.']
    ],
    'stack'
  ),
  box('peach', T("This is a private test. Don't rely on it in an emergency.")),
  btn('Accept', yes, 'main'),
  btn('No thanks', no)
];
const copy = async (text, said) => {
  try {
    await navigator.clipboard.writeText(text);
    say(said);
  } catch {
    say('', 'That could not be copied. Press and hold the code to copy it.');
  }
};
const installSteps = () =>
  h(
    'ol',
    null,
    [
      'Tap the Share button in Safari.',
      'Choose Add to Home Screen, then Add.',
      'Open If I Go Quiet from your Home Screen.'
    ].map(t => h('li', null, t))
  );
const names = {
  handling: 'Handling it',
  cant: "Can't help",
  opened: 'Opened the alert',
  told: 'Alerted, not opened yet'
};

const screens = {
  // Everything a person sees before they are signed in. What the code is decides what comes next.
  setup: () => {
    const phone = iOS && !installed;
    if (joinCode && !form.tried) {
      form.tried = true;
      lookUp(joinCode);
      return [P('Loading')];
    }
    if (form.kind === 'declined')
      return [
        H('You said no'),
        P(`${form.from} will see that in their app. You won't get any alerts, and you can close this page.`)
      ];
    if (form.kind === 'invite' && !form.agreed) {
      const answer = yes => async () => {
        say();
        try {
          await api('answer', { code: form.code, yes });
          if (yes) form.agreed = true;
          else {
            form.kind = 'declined';
            useJoin();
          }
          draw();
          focusTop();
        } catch (e) {
          say('', e.message);
        }
      };
      return invitation(answer(true), answer(false));
    }
    if (phone)
      return form.kind === 'invite'
        ? [
            H('One more step'),
            P(`${form.from} can't alert you yet. iPhone only allows notifications for apps on the Home Screen.`),
            box(
              'blue',
              lab('Your code'),
              h('p', { cls: 'code' }, codeText(form.code)),
              btn('Copy the code', () => copy(codeText(form.code), 'Code copied.'))
            ),
            installSteps(),
            P('Then enter the code there to finish.')
          ]
        : [
            H('If you go quiet, someone will know'),
            P('Check in on your schedule. If you miss one, we try to reach you first, then the people you trust.'),
            lab('First, add this to your Home Screen'),
            P('iPhone only allows notifications for apps on the Home Screen.'),
            installSteps(),
            P('Enter your code there, not here.')
          ];
    if (form.kind === 'invite') {
      form.name ??= '';
      return [
        H('Set up your sign-in'),
        P(`This takes a minute. Then ${form.from} will see that you are their contact.`),
        h(
          'form',
          { onSubmit: signUp },
          field('Your first name', 'name', { required: true, maxlength: 30 }),
          newPin('Choose a PIN', '4 to 6 digits. You need it if you sign in again or turn on check-ins of your own.'),
          h('button', { cls: 'main' }, 'Finish')
        )
      ];
    }
    if (form.kind === 'person')
      return [
        H('Welcome back'),
        h('form', { onSubmit: signUp }, pinField('Your PIN'), h('button', { cls: 'main' }, 'Sign in'))
      ];
    if (form.kind === 'first') {
      form.time ??= '09:00';
      form.grace ??= 30;
      return [
        H('Set up your test'),
        P('You start with two pretend contacts, Kim and Jordan. Their messages come to this phone only.'),
        h(
          'form',
          { onSubmit: signUp },
          field('Your first name', 'name', { required: true, maxlength: 30 }),
          field('Check in every day by', 'time', { type: 'time', required: true }),
          lab('Time to respond before contacts are alerted'),
          graces(),
          newPin('Choose a PIN', '4 to 6 digits. You need it to check in once contacts are alerted.'),
          h('button', { cls: 'main' }, 'Set up')
        )
      ];
    }
    return [
      H('If you go quiet, someone will know'),
      P('Check in on your schedule. If you miss one, we try to reach you first, then the people you trust.'),
      codeForm(['Your code', h('span', null, 'Your own sign-in code, or the code from an invitation')], 'Continue')
    ];
  },
  code: () =>
    newCode
      ? [
          H('Save your sign-in code'),
          P("You need this and your PIN if you change phones or reinstall the app. We can't show it again."),
          box(
            'blue',
            h('p', { cls: 'code' }, newCode),
            btn('Copy the code', () => copy(newCode, 'Code copied.'))
          ),
          P('Keep it somewhere private, such as a password manager.'),
          btn(
            "I've saved it",
            () => {
              newCode = '';
              go('', true);
              draw();
            },
            'main'
          )
        ]
      : [
          H('Your code is hidden'),
          P("If you didn't save it, make a new one in Settings."),
          btn('Done', () => go(''), 'main')
        ],
  // An invitation opened by someone who already has the app.
  join: () => {
    if (joinCode && !form.tried) {
      form.tried = true;
      lookUp(useJoin());
      return [P('Loading')];
    }
    if (form.kind === 'invite')
      return invitation(
        () => send('accept', { code: form.code }, `You are now ${form.from}'s contact.`, ''),
        async () => {
          try {
            await api('answer', { code: form.code, yes: false });
            go('', true);
            draw();
            say('You said no. They will see that in their app.');
          } catch (e) {
            say('', e.message);
          }
        }
      );
    return [
      H('Enter an invitation code'),
      form.kind && P('That is a sign-in code, not an invitation.'),
      codeForm('Invitation code', 'Continue'),
      btn('Cancel', () => go(''))
    ];
  },
  '': () => {
    const t =
      [d.main, d.timer].find(x => x?.live) || [d.main, d.timer].find(x => x && ['late', 'last'].includes(x.phase));
    return t ? (t.live ? alertScreen(t) : alarmScreen(t)) : homeScreen();
  },
  done: () => [
    sky(
      H("You're checked in"),
      T(
        form.told ? `We told ${form.told} that you are safe. ` : '',
        d.main.phase === 'paused' ? 'Check-ins are paused.' : `Your next check-in is ${low(when(d.main.due))}.`
      ),
      d.timer && T(`Your timer still ends ${low(when(d.timer.due))}.`)
    ),
    roof(),
    wall(
      h('div', { cls: 'door lit light-up' }, fan(), svg('tick', '0 0 24 24', '<path d="M5 13l4.500 4.500L19 7.500"/>')),
      btn('Done', () => go('', true), 'main white'),
      btn('Leave a note for contacts', () => go('note', true), 'clear')
    )
  ],
  note: () => {
    form.text ??= d.details.note?.text || '';
    return [
      H('Leave a note'),
      P(
        'Say where you are or what you are doing. Contacts see it only if you miss your next check-in or ask for help. Your next check-in deletes it.'
      ),
      field('Your note', 'text', { rows: 4, maxlength: 300 }),
      btn(
        'Save note',
        () => send('note', { text: form.text }, form.text.trim() ? 'Note saved.' : 'Note removed.', ''),
        'main'
      ),
      btn('Cancel', () => go(''))
    ];
  },
  timer: () => {
    form.minutes ??= 60;
    const saved = d.details.saved || [],
      use = [
        [30, '30 minutes'],
        [60, '1 hour'],
        [120, '2 hours'],
        [240, '4 hours']
      ];
    return [
      H('Start a timer'),
      P('For a walk, a date or the trip home. Your usual check-ins keep going.'),
      saved.length > 0 && [
        lab('Your saved timers'),
        h(
          'div',
          { cls: 'cards' },
          saved.map(s =>
            h(
              'div',
              { cls: 'pair' },
              card(s.name, use.find(u => u[0] === s.minutes)?.[1], () => {
                form = { minutes: s.minutes, plan: s.name, more: s.more };
                draw();
              }),
              btn('Delete', () => send('forgetTimer', { name: s.name }, 'Saved timer deleted.'), 'link')
            )
          )
        ),
        lab('Or set a new one')
      ],
      pick(
        use.map(([m, t]) => [m, t, `Ends ${low(when(now() + m * MIN))}`]),
        form.minutes,
        v => {
          form.minutes = v;
        }
      ),
      field('Where are you going, and who with?', 'plan', { maxlength: 200 }),
      field('Route, car or anything else (optional)', 'more', { maxlength: 300 }),
      P("Contacts see this only if you don't end the timer or answer the warning."),
      toggle('Save for next time', 'Needs a place or name above', form.keep, v => {
        form.keep = v;
      }),
      btn(
        'Start timer',
        () =>
          act(
            'startTimer',
            { minutes: form.minutes, plan: form.plan, more: form.more, keep: form.keep },
            'Timer started.'
          ),
        'main'
      ),
      btn('Cancel', () => go(''))
    ];
  },
  more: () => {
    form.minutes ??= 60;
    const { base } = d.main;
    const choices = [
      [30, '30 minutes later'],
      [60, '1 hour later'],
      [120, '2 hours later']
    ].filter(([m]) => base + m * MIN > now());
    return [
      H('Need more time?'),
      P('Move this one check-in. The ones after it stay the same.'),
      pick(
        choices.map(([m, t]) => [m, t, when(base + m * MIN)]),
        form.minutes,
        v => {
          form.minutes = v;
        }
      ),
      T('If you miss the new time, your contacts are alerted as usual.'),
      btn('Save the new time', () => act('postpone', { minutes: form.minutes }, 'Check-in moved.'), 'main'),
      btn('Cancel', () => go(''))
    ];
  },
  pause: () => {
    form.hours ??= 24;
    return [
      H('Pause check-ins?'),
      T(
        'Nobody will be alerted if something happens while you are paused.',
        d.timer ? ' Your timer keeps running.' : ''
      ),
      pick(
        [
          [4, '4 hours'],
          [24, '24 hours'],
          [72, '3 days']
        ].map(([v, t]) => [v, t, `Until ${low(when(now() + v * 60 * MIN))}`]),
        form.hours,
        v => {
          form.hours = v;
        }
      ),
      toggle('Tell my contacts', '', form.tell, v => {
        form.tell = v;
      }),
      btn(
        'Pause check-ins',
        () => act('pause', { hours: form.hours, tell: !!form.tell }, 'Check-ins are paused.'),
        'main'
      ),
      btn('Keep checking in', () => go(''))
    ];
  },
  help: () => [
    H([d.main, d.timer].some(t => t?.live) ? 'Tell them you need help?' : 'Alert your contacts now?'),
    [d.main, d.timer].some(t => t?.live)
      ? T(
          d.helpAll
            ? 'All your contacts will be told that you are asking for help. If there is no answer, we keep trying.'
            : 'Everyone already alerted will be told that you are asking for help. If there is no answer, we keep trying.'
        )
      : !d.contacts[0]
        ? T('You have no contacts for us to alert. You can still text someone from your own phone.')
        : d.helpAll && d.contacts[1]
          ? T(`We will alert ${and(d.contacts.map(c => c.name))} at once, and keep trying until someone responds.`)
          : T(
              `We will ${firstHow(d.contacts[0])}.`,
              d.contacts[1] ? ` If there is no answer, we try ${and(d.contacts.slice(1).map(c => c.name))}.` : ''
            ),
    d.contacts.length > 0 && whoIsReal(),
    box('peach', lab('In immediate danger?'), T('Call 000 yourself. This app does not contact police.')),
    d.contacts.length > 0 &&
      btn('Yes, alert them now', () => act('sos', {}, 'Your contacts are being alerted.'), 'main orange tall'),
    btn('Text from my own phone', ownText),
    P('This opens Messages. Nothing goes until you choose who and tap Send.'),
    btn('Cancel', () => go(''))
  ],
  steps: () => {
    const t = d.main,
      g = d.plan.grace,
      a = d.timing,
      at = m => time(t.due + m * MIN);
    if (t.quick) return [H('The quick test'), P('It runs every step in about seven minutes, using shorter gaps.'), 0];
    return [
      H('If you miss your check-in'),
      P('Check in at any point and everything stops.'),
      rows(
        [
          [at(-a.remindBefore), 'Your phone reminds you.'],
          [at(0), 'You get a notification asking if you are OK.'],
          [at(g - a.lastWarningBefore), 'You get a last warning.'],
          ...d.contacts.map((c, i) => [
            at(g + i * a.nextContactAfter),
            `${i ? 'If there is no answer, we' : 'We'} ${firstHow(c)}.`
          ])
        ],
        'side'
      ),
      box(
        'peach',
        lab('The app never calls 000'),
        T('Your contacts decide whether to call. If you are in danger, call 000 yourself if you can.')
      )
    ];
  },
  history: () => [
    H('Activity'),
    P('Only you can see this. It goes back 30 days.'),
    d.events.length ? rows(d.events.map(e => [e.text, when(e.at)])) : P('Nothing yet.')
  ],
  messages: () => [
    H('Messages'),
    P("Everything sent in the last 30 days. Tap a pretend contact's message to see what they would see."),
    h(
      'ul',
      { cls: 'log' },
      d.messages.length
        ? d.messages.map(m =>
            h(
              'li',
              null,
              m.link !== '/' ? h('a', { href: m.link }, m.title) : h('b', null, m.title),
              T(m.body),
              P(sent(m))
            )
          )
        : h('li', null, 'No messages yet.')
    )
  ],
  settings: () => {
    const off = d.main.phase === 'off',
      list = (title, ...kids) => [lab(title), h('div', { cls: 'list' }, kids)];
    return [
      H('Settings'),
      list(
        'This phone',
        card('Notifications', pushOn ? 'On' : 'Off', () => go('notifications')),
        toggle('Larger text', 'Makes everything in this app bigger', localStorage.large === '1', v => {
          localStorage.large = v ? '1' : '';
          sizeText();
        })
      ),
      !off &&
        list(
          'Your check-ins',
          card('Schedule', planText(d.plan), () => go('schedule')),
          card('Check-in method and PIN', d.plan.method === 'pin' ? 'PIN' : 'One tap', () => go('method')),
          card(
            'Emergency details',
            ['phone', 'addr', 'med', 'access', 'care'].some(k => d.details[k]) ? 'Added' : 'Not added yet',
            () => go('details')
          ),
          toggle("Let contacts ask if I'm OK", 'You get a notification. It never starts an alert', !d.noAsks, v =>
            act('asks', { on: v }, v ? 'Contacts can ask if you are OK.' : 'Contacts can no longer ask.', 'settings')
          )
        ),
      list(
        'You and others',
        off && card('Check-in method and PIN', d.plan.method === 'pin' ? 'PIN' : 'One tap', () => go('method')),
        card('Who Get help now alerts', d.helpAll ? 'All contacts at once' : 'Contacts in order', () =>
          go('helpOrder')
        ),
        card('I have an invitation code', "To be someone's contact", () => go('join')),
        card('Your account', 'Sign-in code, turning off and deleting', () => go('account'))
      ),
      list(
        'About this test',
        !off && card('Run a quick test', 'Every step in about seven minutes', () => go('quick')),
        card('Messages', 'What you and your contacts were sent', () => go('messages')),
        card("What isn't connected yet", 'Texts, calls, files and more', () => go('real'))
      )
    ];
  },
  schedule: () => {
    const p = d.plan;
    form.mode ??= p.every ? 'hours' : 'daily';
    form.time ??= p.time;
    form.grace ??= p.grace;
    form.every ??= p.every || 12;
    form.days ??= p.days || [0, 1, 2, 3, 4, 5, 6];
    form.isQuiet ??= !!p.quiet;
    form.from ??= p.quiet?.[0] || '22:00';
    form.to ??= p.quiet?.[1] || '07:00';
    form.tz ??= wantZone || d.tz;
    wantZone = '';
    const hours = form.mode === 'hours';
    return [
      H('Schedule'),
      pick(
        [
          ['daily', 'Once a day', 'Choose the time and the days'],
          ['hours', 'Every few hours', 'With quiet hours if you want them']
        ],
        form.mode,
        v => {
          form.mode = v;
        }
      ),
      field(hours ? 'Starting from' : 'Check in by', 'time', { type: 'time', required: true }),
      hours
        ? [
            lab('Repeat every'),
            pick(
              [4, 6, 8, 12].map(n => [n, `${n} hours`]),
              form.every,
              v => {
                form.every = v;
              },
              'chips four'
            ),
            toggle('Quiet hours', 'No check-ins while you sleep', form.isQuiet, v => {
              form.isQuiet = v;
            }),
            form.isQuiet && [
              h('div', { cls: 'two' }, field('From', 'from', { type: 'time' }), field('Until', 'to', { type: 'time' })),
              P('Nobody will be alerted for a check-in during these hours.')
            ]
          ]
        : [
            lab('On these days'),
            h(
              'div',
              { cls: 'days', role: 'group', 'aria-label': 'Days to check in' },
              WEEK.map(n => {
                const on = form.days.includes(n);
                return h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': String(on),
                    'aria-label': DAYS[n],
                    onClick: () => {
                      form.days = on ? form.days.filter(x => x !== n) : [...form.days, n].sort();
                      draw();
                    }
                  },
                  DAYS[n][0]
                );
              })
            ),
            form.days.length < 7 && P('Nobody will be alerted on the days you leave out.')
          ],
      lab('Time to respond before contacts are alerted'),
      graces(),
      away()
        ? [
            lab('Time zone'),
            pick(
              [d.tz, phoneZone].map(z => [z, zoneTime(z), `It is ${clockIn(now(), z)} there now`]),
              form.tz,
              v => {
                form.tz = v;
              }
            )
          ]
        : P(`Times are in ${zoneTime(d.tz)}. If your phone moves to another time zone, you can change it here.`),
      btn(
        'Save',
        () =>
          act(
            'settings',
            {
              time: form.time,
              grace: form.grace,
              tz: form.tz,
              ...(hours
                ? { every: form.every, quiet: form.isQuiet ? [form.from, form.to] : null }
                : { days: form.days })
            },
            'Schedule saved.',
            'settings'
          ),
        'main'
      ),
      btn('Cancel', () => go('settings'))
    ];
  },
  helpOrder: () => {
    form.all ??= d.helpAll;
    return [
      H('Who does Get help now alert?'),
      pick(
        [
          [true, 'All contacts at once', 'Quickest way to reach someone'],
          [
            false,
            'In order',
            `Your first contact, then the next after ${d.timing.nextContactAfter} minutes without an answer`
          ]
        ],
        form.all,
        v => {
          form.all = v;
        }
      ),
      P('If you miss a check-in, contacts are always alerted in order.'),
      btn('Save', () => act('helpOrder', { all: form.all }, 'Saved.', 'settings'), 'main'),
      btn('Cancel', () => go('settings'))
    ];
  },
  method: () => {
    form.method ??= d.plan.method;
    return [
      H('How will you check in?'),
      pick(
        [
          ['tap', 'One tap', 'Quickest'],
          ['pin', 'PIN', 'Every check-in, and to move one or end a timer']
        ],
        form.method,
        v => {
          form.method = v;
        }
      ),
      P(
        'Once contacts are alerted, checking in always needs your PIN. So does pausing or changing your settings. Face ID needs the App Store version.'
      ),
      btn('Save', () => act('method', { method: form.method }, 'Check-in method saved.', 'settings'), 'main'),
      lab('Change your PIN'),
      field('Current PIN', 'pin', pinInput()),
      newPin('New PIN', '4 to 6 digits', 'next'),
      btn('Change PIN', () =>
        pinsDiffer('next')
          ? say('', pinsDiffer('next')) || scrollTo(0, 0)
          : send('pin', { pin: form.pin, next: form.next }, 'PIN changed.', 'settings')
      ),
      btn('Cancel', () => go('settings'))
    ];
  },
  contacts: () => {
    form.list ??= d.contacts.map(c => ({ ...c }));
    const l = form.list,
      was = JSON.stringify(d.contacts),
      changed = JSON.stringify(l) !== was;
    return [
      H('Contacts'),
      P(
        l.length > 1
          ? `If you miss a check-in, we alert them in this order.${d.helpAll ? ' Get help now alerts all of them at once.' : ' Get help now uses the same order.'}`
          : l.length
            ? 'We alert them if you miss a check-in.'
            : 'You have no contacts, so nobody is told if you miss a check-in.'
      ),
      l.map((c, i) =>
        h(
          'div',
          { cls: 'person' },
          c.user
            ? [
                lab(`${i + 1}. ${c.name}`),
                P(
                  c.ready
                    ? 'Accepted your invitation. Their notifications are on.'
                    : "Accepted, but their notifications are off. They won't see an alert until they open the app and turn them on."
                )
              ]
            : [
                h(
                  'label',
                  null,
                  `${i + 1}. Pretend contact`,
                  h('input', {
                    value: c.name,
                    maxlength: 20,
                    autocomplete: 'off',
                    onInput: e => {
                      c.name = e.target.value;
                    }
                  })
                ),
                toggle(
                  'Has the app',
                  c.app ? 'Gets a notification first, then a text' : 'Gets texts only',
                  c.app,
                  v => {
                    c.app = v;
                  }
                )
              ],
          h(
            'div',
            { cls: 'two' },
            i > 0 &&
              btn('Alert sooner', () => {
                l.splice(i - 1, 0, l.splice(i, 1)[0]);
                draw();
              }),
            btn('Remove', () => {
              l.splice(i, 1);
              draw();
            })
          )
        )
      ),
      (changed || pretend().length > 0) && [
        changed &&
          T(
            'You have changes to save. ',
            l.filter(c => c.user).length < real().length
              ? 'Anyone you removed is told they are no longer your contact.'
              : ''
          ),
        btn(
          'Save changes',
          () =>
            act('contacts', { list: l }, 'Contacts saved.', 'contacts').then(ok => {
              if (ok) {
                form = {};
                draw();
              }
            }),
          'main'
        )
      ],
      d.invites.length > 0 && [
        lab('Invitations'),
        d.invites.map(v =>
          h(
            'div',
            { cls: 'person' },
            lab(v.name),
            P(
              {
                sent: 'Not answered yet. The code runs out 7 days after you made it.',
                agreed: "Said yes, but hasn't finished setting up. They don't get alerts yet.",
                declined: 'Said no.',
                expired: 'The code has run out. Invite them again if you still want to.'
              }[v.status]
            ),
            btn(v.status === 'sent' || v.status === 'agreed' ? 'Cancel invitation' : 'Remove from this list', () =>
              send('uninvite', { id: v.id }, 'Invitation removed.', 'contacts')
            )
          )
        )
      ],
      !changed &&
        l.length + d.invites.filter(v => ['sent', 'agreed'].includes(v.status)).length < d.most && [
          btn(
            'Invite someone',
            () => (JSON.stringify(l) === was ? go('invite') : say('', 'Save your changes first.')),
            changed || pretend().length ? '' : 'main'
          ),
          btn('Add a pretend contact', () => {
            l.push({ name: '', app: false });
            draw();
          })
        ],
      changed &&
        btn('Cancel changes', () => {
          form = {};
          draw();
        })
    ];
  },
  invite: () => {
    if (invited && form.made) {
      const url = location.origin + invited.path,
        text = `Will you be my safety contact on If I Go Quiet, a check-in app? If I miss a check-in, it asks you to see if I'm OK. This link explains it, and you can say no. Your code is ${invited.code}.`;
      return [
        H(`Send this to ${invited.name}`),
        P("We don't contact them. You send it yourself, and they can say yes or no."),
        box(
          'blue',
          lab('Their code'),
          h('p', { cls: 'code' }, invited.code),
          P("It works once and runs out in 7 days. We can't show it again.")
        ),
        navigator.share
          ? btn('Share the invitation', () => navigator.share({ text, url }).catch(() => {}), 'main')
          : '',
        btn('Copy the invitation', () => copy(`${text} ${url}`, 'Invitation copied.'), navigator.share ? '' : 'main'),
        T(`${invited.name} gets no alerts until they accept and finish setting up.`),
        btn('Done', () => go('contacts'))
      ];
    }
    return [
      H('Invite a contact'),
      P('Choose someone you trust who can check on you.'),
      field('Their first name', 'who', { maxlength: 20 }),
      btn(
        'Make an invitation',
        () =>
          send('invite', { name: form.who }).then(ok => {
            if (ok) {
              form.made = true;
              draw();
              focusTop();
            }
          }),
        'main'
      ),
      btn('Cancel', () => go('contacts'))
    ];
  },
  watch: id => {
    const w = d.watching.find(x => x.id === +id);
    if (!w) return [H('You are not their contact now'), btn('Done', () => go(''), 'main')];
    if (form.sure)
      return [
        H(`Stop being ${w.name}'s contact?`),
        T(`You won't get any more alerts about ${w.name}. We will tell them, so they can choose someone else.`),
        btn(
          'Yes, stop',
          () => send('leave', { id: w.id }, `You are no longer ${w.name}'s contact.`, ''),
          'main orange'
        ),
        btn('Keep being their contact', () => {
          form.sure = false;
          draw();
          focusTop();
        })
      ];
    return [
      H(w.name),
      w.alert
        ? box(
            'peach',
            lab(w.test ? 'A test alert is active' : 'An alert is active'),
            h('a', { cls: 'button', href: w.alert }, 'Open the alert')
          )
        : [
            P(watchText(w)),
            !w.off &&
              !w.noAsks &&
              !w.asked && [
                btn(
                  `Ask if ${w.name} is OK`,
                  () => send('ask', { id: w.id }, `We asked ${w.name}. You will get a notification when they answer.`),
                  'main'
                ),
                P("This sends one notification. It doesn't start an alert.")
              ],
            w.noAsks && P(`${w.name} has turned off "Are you OK?" requests.`),
            T(`If you are worried, call ${w.name}. In an emergency, call 000.`)
          ],
      btn('Stop being their contact', () => {
        form.sure = true;
        draw();
        focusTop();
      }),
      btn('Done', () => go(''))
    ];
  },
  begin: () => {
    form.time ??= '09:00';
    form.grace ??= 30;
    return [
      H('Turn on your own check-ins'),
      P("We ask if you are OK each day. If you don't answer, we alert the contacts you choose."),
      field('Check in every day by', 'time', { type: 'time', required: true }),
      lab('Time to respond before contacts are alerted'),
      graces(),
      btn(
        'Turn on check-ins',
        () =>
          act(
            'begin',
            { time: form.time, grace: form.grace, tz: phoneZone },
            'Check-ins are on. Now invite a contact.',
            'contacts'
          ),
        'main'
      ),
      btn('Cancel', () => go(''))
    ];
  },
  account: () => {
    if (form.erase)
      return [
        H('Delete your account?'),
        T("This deletes your check-ins, details, messages and history from the server. It can't be undone."),
        real().length > 0 && T(`${and(real().map(c => c.name))} will be told they are no longer your contact.`),
        d.watching.length > 0 && T(`${and(d.watching.map(w => w.name))} will be told you are no longer their contact.`),
        btn(
          'Delete everything',
          () =>
            send('erase', {}).then(() => {
              if (!d) say('Your account has been deleted.');
            }),
          'main orange'
        ),
        btn('Keep my account', () => {
          form.erase = false;
          draw();
          focusTop();
        })
      ];
    const off = d.main.phase === 'off';
    return [
      H('Your account'),
      P(`Signed in as ${d.name}.`),
      lab('Sign-in code'),
      P(
        'You need your code and PIN if you change phones or reinstall the app. A new code replaces the old one and signs out your other phones.'
      ),
      btn('Make a new code', () => send('newCode', {}, '', 'code')),
      lab('Phones signed in'),
      rows(
        d.devices.map(x => [
          x.here ? `${x.label}, this one` : x.label,
          x.here ? 'In use now' : x.seen ? `Used ${low(day(x.seen))}` : 'Not used lately'
        ])
      ),
      d.devices
        .filter(x => !x.here)
        .map((x, i, l) =>
          btn(
            l.length > 1
              ? `Sign out ${x.label}, ${x.seen ? low(day(x.seen)) : 'not used lately'}`
              : 'Sign out the other phone',
            () => send('signOut', { device: x.id }, 'Signed out.', 'account')
          )
        ),
      d.devices.length > 1 &&
        P('A phone you sign out needs your code and PIN to get back in, and gets no more notifications.'),
      !off && [
        lab('Turn off check-ins'),
        P('Nobody will be alerted for you until you turn them on again. You stay a contact for others.'),
        btn('Turn off check-ins', () => act('stop', {}, 'Check-ins are off.'))
      ],
      lab('Delete your account'),
      btn(
        'Delete my account',
        () => {
          form.erase = true;
          draw();
          focusTop();
        },
        'help'
      )
    ];
  },
  details: () => {
    for (const k of ['phone', 'addr', 'med', 'access', 'care']) form[k] ??= d.details[k] || '';
    return [
      H('Emergency details'),
      P(
        'Contacts see these only during an alert. You can leave any of them blank. They are encrypted before they are saved.'
      ),
      field('Your mobile number', 'phone', { type: 'tel', maxlength: 20 }, 'So a contact can call you from the alert'),
      field('Home address', 'addr', { maxlength: 160 }),
      field('Medical notes', 'med', { rows: 3, maxlength: 300 }),
      field('Getting in', 'access', { maxlength: 200 }, 'Such as where a spare key is, or who can let someone in'),
      field('People or pets who need care', 'care', { rows: 3, maxlength: 300 }),
      P('For this test, made-up details are fine. Leave the number blank unless it is yours.'),
      btn(
        'Save',
        () =>
          send(
            'details',
            { phone: form.phone, addr: form.addr, med: form.med, access: form.access, care: form.care },
            'Details saved.',
            'settings'
          ),
        'main'
      ),
      btn('Cancel', () => go('settings'))
    ];
  },
  notifications: () => [
    H('Notifications'),
    pushOn
      ? [
          T('Notifications are on for this phone.'),
          P(
            "A missed check-in shows as a normal notification. A Home Screen app can't ring when your iPhone is on silent, and Focus can hide it. The App Store version can use a real alarm."
          )
        ]
      : pushBox()
  ],
  quick: () => [
    H('Run a quick test'),
    P(
      'This runs a missed check-in with short gaps. Leave the messages unopened and lock your phone to see every step. You can stop it at any time by checking in, and it ends by itself after 15 minutes.'
    ),
    whoIsReal(true),
    P('Your usual schedule starts again afterwards.'),
    btn(
      'Start the quick test',
      () => act('quickTest', {}, 'Quick test started. The first message comes in about a minute.'),
      'main'
    ),
    btn('Cancel', () => go('settings'))
  ],
  real: () => [
    H("What isn't connected yet"),
    P('Check-ins, timers, warnings and the alert steps are real, and run on a server even when your phone is off.'),
    rows(
      [
        ['Texts and calls', "Nobody is texted or called yet. A pretend contact's text arrives here, marked TEST."],
        ['Contacts without the app', "Real contacts need this app to get an alert, because texts aren't connected."],
        ['Loud alarm', 'Needs the App Store version. For now you get a normal notification.'],
        ['Files, messages and email', 'Real storage waits until after the trial and a security test.'],
        ['Check in by text', 'Needs the text provider. This app needs internet to check in.'],
        ['Face ID, location and battery', 'Not built yet.'],
        ['Voice notes, and parent and child', 'Planned for a later release.']
      ],
      'stack'
    ),
    T(
      'You can try these with made-up people in the ',
      h('a', { href: DEMO, target: '_blank', rel: 'noopener' }, 'demonstration'),
      '. Nothing there is sent or connected to this app.'
    )
  ]
};
// The phone's own time zone. It matters only if its clock differs from the check-ins' clock, now or in half a year.
const phoneZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  zoneTime = tz => `${tz.split('/').at(-1).replace(/_/g, ' ')} time`;
const clockIn = (ms, tz) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
    .format(ms)
    .replace(/\u202f/g, ' ');
const away = () =>
  !!phoneZone && [0, 182 * 864e5].some(x => clockIn(now() + x, phoneZone) !== clockIn(now() + x, d.tz));
let wantZone = ''; // Set by the button below, so the schedule screen opens with the phone's zone chosen.
const zoneBox = () =>
  away() &&
  d.can.settings &&
  localStorage.keepZone !== `${d.tz} ${phoneZone}` &&
  box(
    'blue',
    lab(`Your phone is on ${zoneTime(phoneZone)}`),
    T(
      `Your check-ins still use ${zoneTime(d.tz)}. Your next one is at ${time(d.main.nextDue)} there, which is ${clockIn(d.main.nextDue, phoneZone)} on your phone's clock.`
    ),
    btn(`Change to ${zoneTime(phoneZone)}`, () => {
      wantZone = phoneZone;
      go('schedule');
    }),
    btn(
      `Keep ${zoneTime(d.tz)}`,
      () => {
        localStorage.keepZone = `${d.tz} ${phoneZone}`;
        draw();
      },
      'link'
    )
  );
const graces = () =>
  pick(
    [
      [15, '15 min'],
      [30, '30 min'],
      [60, '1 hour']
    ],
    +form.grace,
    v => {
      form.grace = v;
    },
    'chips'
  );
const sent = m =>
  m.status === 'sent'
    ? `Sent ${low(when(m.sent_at))}`
    : m.status === 'failed'
      ? 'Could not be sent'
      : m.tries
        ? `Not sent yet, tried ${m.tries} ${m.tries === 1 ? 'time' : 'times'}. Still trying`
        : 'Sending';
const pushCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushBox = () => {
  const blocked = pushCan() && Notification.permission === 'denied';
  return box(
    'peach',
    lab('Notifications are off'),
    T(
      !pushCan()
        ? "This browser can't receive the messages. Open the app from your Home Screen."
        : blocked
          ? "Turn them on for If I Go Quiet in your phone's Settings. It may be listed there as Deadman's or Check-in test."
          : 'No warning or test message can reach you.'
    ),
    pushCan() && !blocked && btn('Turn on notifications', turnOn, 'main')
  );
};
// Anything that means the person can't rely on their check-ins right now.
const staleBox = () => [
  timerBox(),
  d.stuck > 0 &&
    box(
      'peach',
      lab('Your check-ins are not working'),
      T(
        `The server hasn't been able to run your checks since ${low(when(d.stuck))}, so nobody will be alerted for you. Tell someone you trust another way to reach you.`
      )
    ),
  d.detailsLost &&
    box(
      'peach',
      lab("Your private details can't be read"),
      T("Contacts won't see them during an alert. Add them again."),
      btn('Add my details', () => go('details'))
    )
];
const timerBox = () =>
  d.lastRun > 0 &&
  now() - d.lastRun > 200000 &&
  box(
    'peach',
    lab('The timer has stopped'),
    T("The server has not run its checks for a few minutes. Don't rely on this test until this message goes.")
  );

const codeText = c => {
  const x = String(c)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return `${x.slice(0, 5)}-${x.slice(5)}`;
};
const watchText = w =>
  w.stuck
    ? `${w.name}'s check-ins are not working, so you won't get alerts. Call them if you are worried.`
    : w.off
      ? `${w.name} has check-ins turned off, so you won't get alerts.`
      : w.paused
        ? `Paused until ${low(when(w.paused))}. No alerts until then.`
        : w.asked
          ? `You asked if they are OK at ${time(w.asked)}. No answer yet.`
          : 'No alert right now.';
const watchList = (l = d.watching) =>
  l.length > 0 && [
    !l[0].alert && lab('People you look out for'),
    h(
      'div',
      { cls: 'cards' },
      l.map(w =>
        w.alert
          ? h(
              'a',
              { cls: 'button orange', href: w.alert },
              `${w.test ? 'Test alert' : 'Alert'} for ${w.name}. Open now`
            )
          : card(w.name, watchText(w), () => go(`watch-${w.id}`))
      )
    )
  ];
// Someone who is only a contact, with no check-ins of their own.
const contactHome = () => {
  const live = d.watching.filter(w => w.alert),
    names = and(live.map(w => w.name)),
    test = live.every(w => w.test);
  if (live.length)
    return [
      sky(
        H(test ? `Test alert for ${names}` : `${names} may need help`),
        T(
          test
            ? 'Nothing is wrong. Open it to see what an alert looks like.'
            : 'Open the alert to see what happened and what to do.'
        ),
        watchList(live)
      ),
      roof(),
      wall(h('div', { cls: 'door small' }, fan())),
      body(pushOn === false && pushBox(), staleBox(), watchList(d.watching.filter(w => !w.alert)))
    ];
  return [
    sky(
      staleBox(),
      pushOn === false && pushBox(),
      H(d.watching.length ? (pushOn ? "You're all set" : 'Almost done') : `Hello, ${d.name}`),
      T(
        d.watching.length
          ? pushOn
            ? 'We will notify you here if someone needs you.'
            : "Turn on notifications so you don't miss an alert."
          : "You aren't anyone's contact right now."
      )
    ),
    porch(d.watching.length && pushOn),
    body(
      watchList(),
      box(
        'blue',
        lab('Want check-ins of your own?'),
        T("We ask if you are OK, and alert people you choose if you don't answer."),
        btn('Turn on my check-ins', () => go('begin'))
      )
    )
  ];
};
const tool = (t, name, to) => btn([icon(name), t], () => go(to), 'tool');
function homeScreen() {
  if (d.main.phase === 'off') return contactHome();
  const quiet = unready(),
    live = d.watching.filter(w => w.alert);
  const m = d.main,
    t = d.timer,
    paused = m.phase === 'paused',
    soon = m.phase === 'reminded',
    tools = [
      d.can.startTimer && tool('Timer', 'timer', 'timer'),
      d.can.postpone && tool('More time', 'more', 'more'),
      d.can.pause && !paused && tool('Pause', 'pause', 'pause')
    ].filter(Boolean);
  return [
    sky(
      staleBox(),
      pushOn === false && pushBox(),
      live.length > 0 && watchList(live),
      zoneBox(),
      d.ask && box('peach', lab(`${d.ask.name} asks if you are OK`), T("Tap I'm OK and we will tell them.")),
      !d.contacts.length
        ? box(
            'peach',
            lab('Choose who we alert'),
            T('Until you add someone, nobody is told if you miss a check-in.'),
            btn('Invite a contact', () => go('invite'))
          )
        : quiet.length > 0 &&
            box(
              'peach',
              lab(`${isAre(quiet)} not getting alerts`),
              T('Ask them to open the app and turn on notifications.')
            ),
      h(
        'div',
        null,
        T(
          m.quick
            ? 'Quick test running'
            : paused
              ? 'Paused. Check-ins start again'
              : soon
                ? 'Check in now. It is due by'
                : m.moved
                  ? 'Next check-in, moved'
                  : 'Next check-in'
        ),
        H(when(paused ? m.pausedUntil : m.due))
      ),
      h(
        'div',
        null,
        T(
          paused
            ? `Nobody will be alerted until then. The next check-in after that is ${low(when(m.nextDue))}.`
            : cover(m.first)
        ),
        !paused && link('See what happens', 'steps')
      )
    ),
    roof(),
    wall(
      paused
        ? [
            h('div', { cls: 'door' }, fan(), h('b', null, 'Paused')),
            btn('Resume check-ins', () => act('resume', {}, 'Check-ins are back on.'), 'main white')
          ]
        : [h('button', { type: 'button', cls: 'door lit', onClick: checkIn }, fan(), h('b', null, "I'm OK"))],
      btn('Get help now', () => go('help'), 'help'),
      !paused &&
        m.phase === 'wait' &&
        h(
          'p',
          { cls: 'centre' },
          m.quick
            ? 'Leave it unanswered to see each step.'
            : m.due - now() <= d.timing.early * MIN
              ? 'Tap now and this check-in is done.'
              : `Tap from ${time(m.due - d.timing.early * MIN)} to do this check-in early. Tapping before then won't change it.`
        ),
      t &&
        box(
          'blue',
          lab(`Timer ends at ${time(t.due)}`),
          t.plan && T(t.plan),
          btn('End the timer', () => act('endTimer', {}, "Timer ended. Good to know you're OK."), 'main'),
          btn('Add 30 minutes', () => act('addTime', {}, 'Timer extended.'))
        ),
      tools.length > 0 && h('div', { cls: 'tools' }, tools),
      d.details.note && box('blue', lab('Your note for contacts'), T(d.details.note.text), link('Change', 'note')),
      d.watching.length > live.length && box('blue', watchList(d.watching.filter(w => !w.alert)))
    )
  ];
}
const left = t => {
  const s = Math.max(0, Math.ceil((t.alertAt - now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
function alarmScreen(t) {
  const over = now() >= t.alertAt,
    next = d.contacts.slice(1).map(c => c.name),
    what = t === d.timer ? 'Your timer ended' : 'You missed a check-in';
  return [
    sky(
      T(t.phase === 'last' ? `Last warning. ${what}` : what),
      H('Are you OK?'),
      T(
        !t.first
          ? 'You have no contacts for us to alert.'
          : `If you don't answer, we alert ${t.first} at ${time(t.alertAt)}${next.length ? `, then ${and(next)}` : ''}.`
      )
    ),
    roof(),
    wall(
      h(
        'div',
        { cls: 'door', role: 'timer' },
        fan(),
        h(
          'b',
          null,
          h('span', { id: 'count', 'data-over': String(over) }, over ? 'Now' : left(t)),
          h('small', null, !t.first ? 'since you were due' : over ? `alerting ${t.first}` : `until we alert ${t.first}`)
        )
      ),
      gap()
    ),
    h(
      'div',
      { cls: 'answer' },
      btn("I'm OK, check in", checkIn, 'ok'),
      btn('Get help now', () => go('help'), 'help')
    ),
    h(
      'div',
      { cls: 'wall after' },
      t === d.main && d.can.postpone && btn('I need more time', () => go('more'), 'clear'),
      T('Due ', low(when(t.due)), ". This test can't sound an alarm on a locked iPhone.")
    )
  ];
}
function alertScreen(t) {
  const danger = box('peach', lab('In immediate danger?'), T('Call 000 yourself. This app does not contact police.')),
    safe = btn("I'm OK, check in", checkIn, t.sos ? '' : 'ok');
  return [
    sky(
      H(
        t.handler
          ? `${t.handler} is handling it`
          : `${and(t.told.map(x => x.name))} ${t.told.length > 1 ? 'have' : 'has'} been alerted`
      ),
      T(
        t.sos
          ? 'You asked for help. This screen updates when they respond.'
          : 'If you are OK, check in with your PIN and we will tell everyone you are safe.'
      )
    ),
    porch(false),
    body(
      !t.sos && safe,
      d.can.sos && btn('Get help now', () => go('help'), 'help'),
      t.sos && danger,
      rows(t.told.map(x => [x.name, names[x.state]])),
      ...[unready().filter(c => t.told.some(x => x.name === c.name))].map(
        l =>
          l.length > 0 &&
          box(
            'peach',
            lab(`${and(l.map(c => c.name))} may not have seen this`),
            T('Their notifications are off. Call them yourself if you can.')
          )
      ),
      t.told.some(x => pretend().some(c => c.name === x.name)) &&
        box('blue', T("Pretend contacts' messages came to this phone."), link('See their messages', 'messages')),
      t.quick && real().length > 0 && T("This is a quick test, so real contacts' messages are marked TEST."),
      t.sos
        ? [
            btn('Text from my own phone', ownText, 'main'),
            P('Safe now? Check in with your PIN and we will tell everyone.'),
            safe
          ]
        : danger
    )
  ];
}

// Tabs show on these screens. Every other screen has Back, which goes to the screen named in UP.
const TABS = {
  '': ['Home', 'home'],
  contacts: ['Contacts', 'contacts'],
  history: ['Activity', 'history'],
  settings: ['Settings', 'settings']
};
const UP = {
  schedule: 'settings',
  method: 'settings',
  helpOrder: 'settings',
  details: 'settings',
  notifications: 'settings',
  quick: 'settings',
  messages: 'settings',
  real: 'settings',
  account: 'settings',
  join: 'settings',
  invite: 'contacts'
};
const FULL = ['', 'done'];
function frame(name) {
  const t =
      name === '' &&
      d &&
      ([d.main, d.timer].find(x => x?.live) || [d.main, d.timer].find(x => ['late', 'last'].includes(x?.phase))),
    off = d?.main.phase === 'off',
    theirs = name === '' && off && d.watching.some(w => w.alert);
  const on = document.body.classList,
    tabs = d && !t && Object.hasOwn(TABS, name);
  on.toggle('night', !!t || theirs);
  on.toggle('last', !!t && !t.live && t.phase === 'last');
  on.toggle('full', !!d && FULL.includes(name));
  on.toggle('tabbed', !!tabs);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body)
    .getPropertyValue('--sky')
    .trim();
  $('name').hidden = !($('back').hidden = !d || tabs || !!t || ['done', 'code', 'setup'].includes(name));
  $('back').onclick = () => go(UP[name] ?? '');
  $('tabs').hidden = !tabs;
  $('tabs').replaceChildren(
    ...(tabs
      ? Object.entries(TABS)
          .filter(([k]) => !off || ['', 'settings'].includes(k))
          .map(([k, [text, pic]]) =>
            h(
              'a',
              {
                href: k ? `#${k}` : '/',
                'aria-current': k === name && 'page',
                onClick: e => {
                  e.preventDefault();
                  say();
                  go(k);
                }
              },
              icon(pic),
              text
            )
          )
      : [])
  );
}

function draw(forced) {
  let name = forced || (d ? here() : 'setup');
  const [base, arg] = name.split('-');
  if (arg) name = base;
  if (d && (name === 'setup' || !Object.hasOwn(screens, name))) name = '';
  const at = document.activeElement?.id || '',
    y = scrollY,
    root = $('screen');
  root.replaceChildren(...screens[name](arg).flat(9).filter(Boolean));
  frame(name);
  if (at && at !== 'screen') $(at)?.focus();
  scrollTo(0, y);
}
async function readPush() {
  const sub =
      pushCan() && Notification.permission === 'granted'
        ? await (await navigator.serviceWorker.ready).pushManager.getSubscription()
        : null,
    linked =
      sub && !d.linked
        ? await api('subscribe', sub.toJSON()).then(
            out => {
              take(out);
              return true;
            },
            () => false
          )
        : d.linked,
    on = !!sub && linked;
  if (on !== pushOn) {
    pushOn = on;
    if (['', 'settings', 'notifications'].includes(here())) draw();
  }
}
async function turnOn() {
  say();
  try {
    if ((await Notification.requestPermission()) === 'granted') {
      const reg = await navigator.serviceWorker.ready,
        sub =
          (await reg.pushManager.getSubscription()) ||
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: bytes((await api('status')).key)
          }));
      take(await api('subscribe', sub.toJSON()));
      await readPush();
      draw();
      say('Notifications are on.');
    } else draw();
  } catch (e) {
    say('', `Notifications could not be turned on. ${e.message}`);
  }
}

const LIVE = ['', 'messages', 'history'],
  shape = x => JSON.stringify({ ...x, now: 0, lastRun: 0, key: 0 });
async function refresh() {
  if (busy || document.hidden) return;
  try {
    const out = await api('status');
    if (busy) return;
    const first = !d,
      changed = first || shape(out) !== shape(d),
      alarmed = (first || urgentKey(out) !== urgent) && urgentKey(out).includes('1');
    take(out);
    if ($('problem').dataset.offline) say();
    if (unsure) {
      unsure = false;
      unanswered = { what: '', key: '' };
      go('', true);
      draw();
      focusTop();
      say('You are connected again. This is what the server has now.');
      readPush();
      return;
    }
    if (joinCode && !alarmed) {
      go('join', true);
      draw();
      return;
    }
    if (alarmed && here() !== 'help') {
      go('', true);
      draw();
      focusTop();
    } else if (first || (changed && (LIVE.includes(here()) || here().startsWith('watch-')))) draw();
    readPush();
  } catch (e) {
    if (e.message) {
      if (!d) $('screen').replaceChildren(T(e.message), btn('Try again', refresh, 'main'));
      else if (!$('problem').textContent) {
        say('', e.lost ? 'No connection. What you see may be out of date.' : e.message);
        $('problem').dataset.offline = '1';
      }
    }
  }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
  navigator.serviceWorker.addEventListener('message', e => {
    const to = e.data?.open;
    if (!to) return;
    if (new URL(to).pathname === '/') {
      go('', true);
      refresh();
    } else location.href = to;
  });
}
addEventListener('hashchange', () => {
  say();
  form = {};
  if (d) {
    draw();
    focusTop();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sizeText();
  refresh();
});
setInterval(() => {
  if (d) refresh();
}, 10000);
setInterval(() => {
  const c = $('count');
  if (!c || !d || c.dataset.over === 'true') return;
  const t = [d.main, d.timer].find(x => x && ['late', 'last'].includes(x.phase));
  if (!t) return;
  if (now() >= t.alertAt) draw();
  else c.textContent = left(t);
}, 1000);
refresh();
