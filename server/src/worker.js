// The server: answers the app and the contact page, and runs the timer every minute.
import { contactActs } from './allowed.js';
import { forgetTries } from './auth.js';
import { file } from './files.js';
import { afterSignIn, beforeSignIn } from './handlers.js';
import { DAY, HEADERS, MIN, Problem, json } from './http.js';
import { oldInvites } from './invites.js';
import { getMeta, setMeta } from './meta.js';
import { flush, oldMessages } from './outbox.js';
import { change, checkReach, countStuck, noteSeen, oldEvents, once, repairWatchers, runDue } from './people.js';
import { renew, signedIn, unusedPhones } from './phones.js';
import { publicKey } from './push.js';
import { readLink } from './secrets.js';
import { opened } from './tracks.js';
import { contactView, homeView } from './views.js';

async function readBody(req, origin) {
  if (req.method === 'GET') return null;
  if (req.method !== 'POST') throw new Problem('Not allowed.', 405);
  if (req.headers.get('origin') !== origin) throw new Problem('Not allowed.', 403);
  const text = await req.text();
  if (text.length > 4000) throw new Problem('Too much was sent.', 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    /* refused below */
  }
  if (!body || typeof body !== 'object') throw new Problem('That request could not be read.');
  return body;
}
async function handle(req, env, ctx, now) {
  const { pathname, origin } = new URL(req.url);
  if (pathname === '/health') return health(env, now);
  if (!pathname.startsWith('/api/')) return file(req, pathname);
  const body = await readBody(req, origin),
    res = await answer(req, env, pathname.slice(5), body, now);
  // Messages go out after the reply, so a slow phone never slows a tap. Any that fail are tried again by the timer.
  if (body) ctx.waitUntil(flush(env, now).catch(e => console.error(e.stack || e)));
  return res;
}
// body: what was sent, or null when the app only asks.
async function answer(req, env, name, body, now) {
  if (name === 'contact') return answerContact(req, env, body, now);
  if (body && Object.hasOwn(beforeSignIn, name)) return beforeSignIn[name](env, body, now, req);
  const me = await signedIn(env, req);
  if (!me) return json({ setup: true }, 401);
  const res = await answerApp(req, env, me, name, body, now);
  await renew(env, req, me, res, now);
  return res;
}
async function answerApp(req, env, me, name, body, now) {
  await noteSeen(env, me.person, now);
  if (name === 'status' && !body)
    return json({ ...(await homeView(env, me, now)), key: publicKey(JSON.parse(env.VAPID_KEY)) });
  if (!body || !Object.hasOwn(afterSignIn, name)) throw new Problem('Not found.', 404);
  return (await afterSignIn[name](env, me, body, now, req)) || json(await homeView(env, me, now));
}
// A contact needs no account, only the link from their message.
async function answerContact(req, env, body, now) {
  const link = await readLink(env, req.headers.get('x-link'));
  if (!link) throw new Problem('This link is not right. Open it again from the message.', 404);
  const { owner, contact: id, run } = link;
  await change(env, owner, now, s =>
    body
      ? once(s, body.key, () => contactActs(s, run, now, { id, action: body.action, news: body.news }))
      : opened(s, run, id)
  );
  return json(await contactView(env, link, now));
}

// For an outside monitor, because a timer that has stopped can't report itself. It says nothing about anyone.
async function health(env, now) {
  const last = +(await getMeta(env, 'last_run')) || 0,
    problem =
      now - last > 5 * MIN ? 'The timer has stopped.' : (await countStuck(env, now)) ? 'Some checks are failing.' : '';
  return new Response(problem || 'ok', { status: problem ? 503 : 200, headers: HEADERS });
}
// Once a day, deletes what nobody needs any more.
async function cleanUp(env, now) {
  if (now - (+(await getMeta(env, 'last_clean')) || 0) < DAY) return;
  const old = now - 30 * DAY;
  await env.DB.batch([
    ...oldMessages(env, old, now),
    ...oldEvents(env, old),
    ...oldInvites(env, old),
    ...unusedPhones(env, now)
  ]);
  await setMeta(env, 'last_clean', now);
}

// Tests set their own time.
const clock = env => (env.TEST_CLOCK ? getMeta(env, 'test_now').then(v => +v || Date.now()) : Date.now());
export default {
  async fetch(req, env, ctx) {
    try {
      return await handle(req, env, ctx, await clock(env));
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      console.error(e.stack || e);
      return json({ error: 'The server had a problem. Try again.' }, 500);
    }
  },
  async scheduled(event, env) {
    const now = await clock(env);
    await runDue(env, now);
    await flush(env, now);
    await setMeta(env, 'last_run', now);
    await repairWatchers(env);
    await checkReach(env, now);
    await forgetTries(env, now);
    await cleanUp(env, now);
  }
};
