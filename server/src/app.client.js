const $ = id => document.getElementById(id), show = (el, yes) => { el.hidden = !yes; };
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let data = null, busy = false;

async function api(name, body) {
  let res;
  try { res = await fetch(`/api/${name}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw new Error('No connection. Nothing was changed. Try again.'); }
  const out = await res.json().catch(() => ({ error: 'The server had a problem. Try again.' }));
  if (out.setup) { screen('setup'); throw new Error(''); }
  if (out.error) throw new Error(out.error);
  return out;
}
function screen(name) {
  if (name === 'setup' && iOS && !installed) name = 'install';
  for (const id of ['loading', 'install', 'setup', 'home']) show($(id), id === name);
}
const time = ms => new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).format(ms);
const day = ms => { const d = n => new Date(n).toDateString(), t = Date.now(); return d(ms) === d(t) ? 'today' : d(ms) === d(t + 864e5) ? 'tomorrow' : new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'short' }).format(ms); };

function words(s) {
  const at = time(s.due), when = `${time(s.nextDue)} ${day(s.nextDue)}`;
  if (s.phase === 'handling') return [`${s.contact} is handling it`, 'Check in with your PIN if you are OK.', 1];
  if (s.phase === 'alert') return [`${s.contact} has been alerted`, 'Check in with your PIN if you are OK.', 1];
  if (s.phase === 'late' || s.phase === 'last') return ['Are you OK?', `You missed your ${at} check-in. ${s.first} will be alerted at ${time(s.alertAt)}.`, 1];
  if (s.phase === 'paused') return ['Check-ins are paused', `They start again at ${time(s.pausedUntil)} ${day(s.pausedUntil)}. Your next check-in is ${when}.`];
  if (s.quick) return [`Quick test: check in by ${at}`, 'Leave it unanswered to see each step.'];
  if (s.phase === 'reminded') return [`Check in by ${at}`, 'You can check in now.'];
  return ['Nothing to do right now', `Your next check-in is ${when}. You can check in from 10 minutes before.`];
}
function row(title, sub, link) {
  const li = document.createElement('li'), a = document.createElement('p'), b = document.createElement('p');
  if (link && link !== '/') { const l = document.createElement('a'); l.href = link; l.textContent = title; a.append(l); } else a.textContent = title;
  b.className = 'quiet small'; b.textContent = sub; li.append(a, b);
  return li;
}
const empty = text => { const li = document.createElement('li'); li.className = 'quiet'; li.textContent = text; return li; };

function draw(d) {
  data = d;
  const s = d.state, [title, detail, warn] = words(s), waiting = s.phase === 'wait' && !s.quick;
  screen('home');
  $('title').textContent = title; $('detail').textContent = detail; $('now').classList.toggle('warn', !!warn);
  $('ok').disabled = waiting;
  show($('ok'), s.phase !== 'paused'); show($('resume'), s.phase === 'paused'); show($('help'), !s.live); show($('ownText'), s.live && s.sos);
  $('quick').disabled = s.quick || !['wait', 'paused'].includes(s.phase);
  $('quick').textContent = s.quick ? 'Quick test running' : 'Start a quick test';
  show($('stale'), d.lastRun && d.now - d.lastRun > 200000);
  const status = m => m.status === 'sent' ? `Sent at ${time(m.sent_at)}` : m.status === 'failed' ? 'Could not be sent' : m.tries ? `Not sent yet, tried ${m.tries} ${m.tries === 1 ? 'time' : 'times'}. Still trying` : 'Sending';
  $('messages').replaceChildren(...(d.messages.length ? d.messages.map(m => row(m.title, `${m.body} ${status(m)}.`, m.link)) : [empty('No messages yet.')]));
  $('events').replaceChildren(...d.events.map(e => row(e.text, `${time(e.at)} ${day(e.at)}`)));
  if (!$('settings').contains(document.activeElement) && !$('settings').dataset.edited) { $('settings').time.value = s.time; $('settings').grace.value = s.grace; }
  drawPush();
}

const askPin = () => new Promise(done => {
  const box = $('pinBox'), form = $('pinForm');
  form.reset(); form.querySelector('.error').textContent = '';
  let value = null;
  form.onsubmit = e => { e.preventDefault(); value = form.pin.value; box.close(); };
  $('pinNo').onclick = () => box.close();
  box.onclose = () => done(value);
  box.showModal(); form.pin.focus();
});
async function act(action, extra, said) {
  if (busy) return;
  busy = true; $('problem').textContent = ''; $('said').textContent = '';
  try {
    let out = await api('act', { action, ...extra });
    if (out.needsPin) { const pin = await askPin(); if (!pin) return; out = await api('act', { action, ...extra, pin }); }
    draw(out); $('said').textContent = said; $('title').focus(); scrollTo(0, 0);
    return true;
  } catch (e) { $('problem').textContent = e.message; $('problem').scrollIntoView({ block: 'center' }); } finally { busy = false; }
}

async function drawPush() {
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const sub = can && Notification.permission === 'granted' ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  const on = sub && data.phones > 0;
  $('pushText').textContent = !can ? 'This browser can\'t receive the test messages. Open the app from your Home Screen.' : Notification.permission === 'denied' ? 'Notifications are blocked. Turn them on for Check-in test in your phone\'s Settings.' : 'Notifications are off, so no message can reach you.';
  show($('push'), !on); show($('pushOn'), can && Notification.permission !== 'denied');
}
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function pushOn() {
  $('problem').textContent = '';
  try {
    if (await Notification.requestPermission() === 'granted') {
      const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
      const sub = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(data.key) });
      draw(await api('subscribe', sub.toJSON()));
      $('said').textContent = 'Notifications are on.';
    } else drawPush();
  } catch (e) { $('problem').textContent = `Notifications could not be turned on. ${e.message}`; }
}

$('setupForm').onsubmit = async e => {
  e.preventDefault();
  const form = e.target, err = form.querySelector('.error'), button = form.querySelector('button');
  err.textContent = ''; button.disabled = true;
  try { await api('setup', { ...Object.fromEntries(new FormData(form)), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); draw(await api('status')); $('title').focus(); scrollTo(0, 0); }
  catch (x) { err.textContent = x.message; } finally { button.disabled = false; }
};
$('ok').onclick = () => act('checkIn', {}, 'You are checked in.');
$('resume').onclick = () => act('resume', {}, 'Check-ins are back on.');
$('quick').onclick = () => act('quickTest', {}, 'Quick test started. The first message comes in about a minute.');
$('help').onclick = () => $('helpBox').showModal();
$('helpNo').onclick = () => $('helpBox').close();
$('helpYes').onclick = () => { $('helpBox').close(); act('sos', {}, 'Test sent.'); };
// Opens the phone's own Messages app. Apple needs the user to choose who and tap Send.
document.querySelectorAll('.ownText').forEach(b => { b.onclick = () => { location.href = `sms:?&body=${encodeURIComponent('TEST from my check-in app: I need help. Please call me now.')}`; }; });
$('settings').oninput = e => { e.currentTarget.dataset.edited = '1'; };
$('settings').onsubmit = async e => { e.preventDefault(); const f = e.target; if (await act('settings', Object.fromEntries(new FormData(f)), 'Settings saved.')) delete f.dataset.edited; };
$('pause').onsubmit = e => { e.preventDefault(); act('pause', Object.fromEntries(new FormData(e.target)), 'Check-ins are paused.'); };
$('pushOn').onclick = pushOn;

async function refresh() {
  if (busy || document.hidden) return;
  try { const d = await api('status'); if (!busy) { draw(d); if ($('problem').dataset.offline) { $('problem').textContent = ''; delete $('problem').dataset.offline; } } }
  catch (e) { if (e.message) { if (!data) $('loading').textContent = e.message; else { $('problem').textContent = 'No connection. What you see may be out of date.'; $('problem').dataset.offline = '1'; } } }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.open) location.href = e.data.open; });
}
document.addEventListener('visibilitychange', refresh);
setInterval(() => { if (data) refresh(); }, 10000);
refresh();
