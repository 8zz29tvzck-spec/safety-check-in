const $ = id => document.getElementById(id), show = (el, yes) => { el.hidden = !yes; };
let busy = false;
async function api(action) {
  let res;
  const headers = { 'x-link': location.hash.slice(1) };
  try { res = await fetch('/api/contact', action ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ action }) } : { headers }); }
  catch { throw new Error('No connection. Nothing was changed. Try again.'); }
  const out = await res.json().catch(() => ({ error: 'The server had a problem. Try again.' }));
  if (out.error) throw new Error(out.error);
  return out;
}
function draw(d) {
  show($('loading'), false); show($('page'), true);
  const mine = d.handling === 'you', other = d.handling && !mine;
  $('title').textContent = !d.live ? 'This alert has ended' : mine ? 'You are handling this' : other ? `${d.handling} is handling this` : d.sos ? `${d.name} asked for help` : `${d.name} missed a check-in`;
  $('detail').textContent = !d.live ? (d.canUndo ? `You confirmed ${d.name} is safe. You can undo this for 30 minutes.` : 'There is nothing more to do.')
    : mine ? 'We will ask you for an update in a while.' : other ? 'You can still confirm if you know they are safe.' : `${d.you}, ${d.sos ? `they asked at ${d.due}` : `it was due at ${d.due}`} (${d.zone.split('/').pop().replace(/_/g, ' ')} time).${d.cant ? ' You said you can\'t help. You can change your mind.' : ''}`;
  $('now').classList.toggle('warn', d.live && !mine);
  document.querySelectorAll('.who').forEach(e => { e.textContent = d.name; });
  $('handle').textContent = mine ? 'Still trying to reach them' : 'I\'m handling it';
  $('safe').textContent = `${d.name} is safe`; $('safeTitle').textContent = `Is ${d.name} safe?`;
  show($('live'), d.live); show($('handle'), !other); show($('cant'), !other && !d.cant); show($('undo'), d.canUndo);
}
async function act(action) {
  if (busy) return;
  busy = true; $('problem').textContent = '';
  try { draw(await api(action)); $('title').focus(); scrollTo(0, 0); }
  catch (e) { $('problem').textContent = e.message; } finally { busy = false; }
}
for (const id of ['handle', 'cant', 'undo']) $(id).onclick = () => act(id);
$('safe').onclick = () => $('safeBox').showModal();
$('safeNo').onclick = () => $('safeBox').close();
$('safeYes').onclick = () => { $('safeBox').close(); act('safe'); };
const refresh = () => { if (!busy && !document.hidden) api().then(d => { if (!busy) draw(d); }, e => { if ($('page').hidden) $('loading').textContent = e.message; }); };
document.addEventListener('visibilitychange', refresh);
addEventListener('hashchange', refresh);
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.open) location.href = e.data.open; });
setInterval(refresh, 10000);
refresh();
