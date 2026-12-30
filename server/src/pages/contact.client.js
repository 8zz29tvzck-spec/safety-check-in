const $ = id => document.getElementById(id),
  show = (el, yes) => {
    el.hidden = !yes;
  };
let busy = false,
  last = '',
  updated = '',
  unanswered = { what: '', key: '' };
// Text follows the phone's own size, and "Larger text" if it is on in the app.
{
  const el = document.documentElement,
    n = Math.min(28, parseFloat(getComputedStyle(el).fontSize) * (localStorage.large === '1' ? 1.25 : 1));
  el.style.fontSize = `${n}px`;
  el.classList.toggle('big', n > 20.5);
}
const lost = () =>
  Object.assign(
    new Error("No connection to the server. We can't tell if that went through. Check before you try again."),
    { lost: true }
  );
async function api(body) {
  let res;
  const headers = { 'x-link': location.hash.slice(1) };
  try {
    res = await fetch(
      '/api/contact',
      body
        ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : { headers }
    );
  } catch {
    throw lost();
  }
  if (res.status >= 500) throw lost();
  const out = await res.json().catch(() => ({ error: 'The server had a problem. Try again.' }));
  if (out.error) throw new Error(out.error);
  return out;
}
const ago = ms => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 2
    ? 'just now'
    : m < 90
      ? `${m} minutes ago`
      : m < 2880
        ? `${Math.round(m / 60)} hours ago`
        : `${Math.round(m / 1440)} days ago`;
};
function row(name, value) {
  const div = document.createElement('div'),
    a = document.createElement('dt'),
    b = document.createElement('dd');
  a.textContent = name;
  b.textContent = value;
  div.append(a, b);
  return div;
}
const clearProblem = () => {
  $('problem').textContent = '';
  delete $('problem').dataset.stale;
};
function draw(d) {
  updated = new Intl.DateTimeFormat('en-AU', {
    timeZone: d.zone,
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(d.now);
  if ($('problem').dataset.stale) clearProblem();
  const { now, ...rest } = d,
    key = JSON.stringify(rest) + Math.floor(now / 60000);
  if (key === last) return;
  last = key;
  show($('loading'), false);
  show($('page'), true);
  const when = ms =>
    new Intl.DateTimeFormat('en-AU', {
      timeZone: d.zone,
      weekday: 'long',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    })
      .format(ms)
      .replace(/\u202f/g, ' ');
  const mine = d.handling === 'you',
    other = d.handling && !mine;
  document.body.classList.toggle('night', d.live);
  $('door').classList.toggle('lit', !!d.clear && !d.live);
  document.querySelector('meta[name=theme-color]').content = d.live ? '#1A2247' : '#CDE8E4';
  $('testNote').textContent = d.test
    ? `${d.name} is running a test. Nothing is wrong.`
    : 'This is what your pretend contact would see.';
  show($('testNote'), !!d.live && (d.test || d.pretend));
  $('title').textContent = !d.live
    ? d.pausedUntil
      ? `${d.name} has paused check-ins`
      : d.clear
        ? `${d.name} is safe`
        : 'This alert has ended'
    : mine
      ? 'You are handling this'
      : other
        ? `${d.handling} is handling this`
        : d.sos
          ? `${d.name} asked for help`
          : d.timer
            ? `${d.name} didn't end a timer`
            : `${d.name} missed a check-in`;
  $('detail').textContent = !d.live
    ? d.canUndo
      ? `You confirmed ${d.name} is safe. You can undo this for 30 minutes.`
      : d.pausedUntil
        ? `There will be no alerts until ${when(d.pausedUntil)}.`
        : d.clear
          ? `${d.clear.text.replace(/\.$/, '')}, ${when(d.clear.at)}. There is nothing more to do.`
          : 'There is nothing more to do.'
    : mine
      ? 'We will ask you for an update in a while.'
      : other
        ? 'You can still confirm if you know they are safe.'
        : `${d.you}, we tried ${d.name} and got no answer.${d.cant ? " You said you can't help. You can change your mind." : ''}`;
  if (d.live && d.sos && !d.handling && !d.cant)
    $('detail').textContent = `${d.you}, they asked for help ${ago(now - d.dueAt)}.`;
  document.querySelectorAll('.who').forEach(e => {
    e.textContent = d.name;
  });
  $('handle').textContent = mine ? 'Still trying to reach them' : "I'm handling it";
  $('safe').textContent = `${d.name} is safe`;
  $('safeTitle').textContent = `Have you seen or spoken to ${d.name}?`;
  show($('live'), d.live);
  show($('reply'), d.live);
  show($('handle'), !other);
  show($('cant'), !other && !d.cant);
  show($('undo'), d.canUndo);
  show($('mine'), mine);
  if (!d.live) return;
  const phone = d.phone.replace(/[^+\d]/g, '');
  show($('call'), phone.length > 2);
  $('call').href = `tel:${phone}`;
  $('call').textContent = `Call ${d.name}`;
  const steps = d.sos
    ? [
        `Call ${d.name} now. They asked for help, so treat this as real.`,
        "If you can't reach them, go to them or send someone nearby, if it is safe.",
        'If they are in danger, or you strongly suspect it, call 000. This app does not call for you.'
      ]
    : [
        `Call ${d.name}. A missed ${d.timer ? 'timer' : 'check-in'} may be a mistake.`,
        'If there is no answer, ask someone nearby to look, or go yourself if it is safe.',
        'If they are in danger, or you strongly suspect it, call 000 and ask for police. This app does not call for you.'
      ];
  $('steps').replaceChildren(
    ...steps.map(t => {
      const li = document.createElement('li');
      li.textContent = t;
      return li;
    })
  );
  const plan = [d.plan, d.more].filter(Boolean).join('. ').replace(/\.$/, '');
  show($('planBox'), !!plan);
  $('plan').textContent = plan && !d.timer ? `${plan}. The timer was set to end ${when(d.planEnds)}.` : plan;
  show($('noteBox'), !!d.note);
  $('noteHead').textContent = d.note ? `${d.name}'s note, ${when(d.note.at)}` : '';
  $('note').textContent = d.note?.text || '';
  const facts = [
    ['Phone', d.phone],
    [d.sos ? 'Asked for help' : d.timer ? 'Timer ended' : 'Missed', `${when(d.dueAt)}, ${ago(now - d.dueAt)}`],
    ['Last check-in', d.last ? when(d.last) : 'None yet'],
    ['App last opened', d.seen ? when(d.seen) : ''],
    ['Address', d.addr],
    ['Medical notes', d.med],
    ['Getting in', d.access],
    ['Needs care', d.care]
  ].filter(f => f[1]);
  $('facts').replaceChildren(...facts.map(f => row(...f)));
  $('updates').replaceChildren(
    ...d.updates.map(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'card';
      b.textContent = t;
      b.onclick = () => act({ action: 'news', news: t }, `Sent: ${t}.`);
      return b;
    })
  );
  const n = d.name;
  $('script').textContent =
    `I'm worried about ${n}. ${d.sos ? `${n} used a safety app to ask for help ${ago(now - d.dueAt)}.` : `${n} ${d.timer ? 'did not end a safety timer' : 'missed a safety check-in'} due ${ago(now - d.dueAt)} and isn't answering.`}${d.last ? ` The last check-in was ${when(d.last)}.` : ''}${d.addr ? ` The address is ${d.addr}.` : ''}${d.med ? ` Medical notes: ${d.med}.` : ''}${d.plan ? ` The plan was: ${d.plan}.` : ''}`;
}
// Asks up to three times. The key lets the server recognise a repeat, so nothing happens twice.
async function actOnce(body) {
  const what = JSON.stringify(body);
  if (unanswered.what !== what) unanswered = { what, key: crypto.randomUUID() };
  for (let i = 1; ; i++)
    try {
      const out = await api({ ...body, key: unanswered.key });
      unanswered.what = '';
      return out;
    } catch (e) {
      if (!e.lost) unanswered.what = '';
      if (!e.lost || i === 3) throw e;
      $('said').textContent = 'No answer yet. Checking if that went through.';
      await new Promise(r => setTimeout(r, i * 1000));
    }
}
async function act(body, said = '') {
  if (busy) return;
  busy = true;
  clearProblem();
  $('said').textContent = '';
  try {
    draw(await actOnce(body));
    $('said').textContent = said;
    $('title').focus({ preventScroll: true });
    scrollTo(0, 0);
  } catch (e) {
    $('said').textContent = '';
    $('problem').textContent = e.message;
    if (e.lost) $('problem').dataset.stale = '1';
    scrollTo(0, 0);
  } finally {
    busy = false;
  }
}
for (const id of ['handle', 'cant', 'undo']) $(id).onclick = () => act({ action: id });
$('safe').onclick = () => $('safeBox').showModal();
$('safeNo').onclick = () => $('safeBox').close();
$('safeYes').onclick = () => {
  $('safeBox').close();
  act({ action: 'safe' });
};
const refresh = () => {
  if (!busy && !document.hidden)
    api().then(
      d => {
        if (!busy) {
          unanswered.what = '';
          draw(d);
        }
      },
      e => {
        if ($('page').hidden) $('loading').textContent = e.message;
        else if (!busy && !$('problem').textContent) {
          $('said').textContent = '';
          $('problem').textContent = `No connection. This page may be out of date. Last updated ${updated}.`;
          $('problem').dataset.stale = '1';
        }
      }
    );
};
document.addEventListener('visibilitychange', refresh);
addEventListener('hashchange', () => {
  last = '';
  refresh();
});
navigator.serviceWorker?.addEventListener('message', e => {
  if (e.data?.open) location.href = e.data.open;
});
setInterval(refresh, 10000);
refresh();
