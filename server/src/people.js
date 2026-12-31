// Each person's record and history, and who watches whom. Only this file reads or writes those tables (people, events, watchers).
import { MIN, Problem } from './http.js';
import { adding, cancelling, tellOnce } from './outbox.js';
import { reachable } from './phones.js';
import { advanceAll, blank, nextStep, noteReach, upgrade } from './tracks.js';
import { readDetails, sealDetails } from './vault.js';

export const MOST_PEOPLE = 10;

// One person's record. If it is damaged, only they are affected.
export function readState({ id, state }) {
  try {
    const s = JSON.parse(state);
    if (!Array.isArray(s.contacts)) throw new Error('No contacts list');
    return upgrade(s);
  } catch (e) {
    console.error(id, 'state', e.stack || e);
    return null;
  }
}
export async function load(env, id) {
  const row = await env.DB.prepare('SELECT id, state, version, details, failed, seen FROM people WHERE id = ?')
    .bind(id)
    .first();
  if (!row) return null;
  const state = readState(row);
  if (!state)
    throw new Problem(
      "These saved check-ins can't be read, so nobody will be alerted by them. Tell whoever runs this test. If someone may need help, call them.",
      409
    );
  return { ...row, state };
}

// Saves the new state, private details and messages together, and only if nobody else changed them first.
async function save(env, before, s, out, now, details = before.details) {
  const { id } = before,
    writer = crypto.randomUUID(),
    guard = `EXISTS (SELECT 1 FROM people WHERE id = ${+id} AND writer = ?)`,
    due = nextStep(s);
  const work = [
    env.DB.prepare(
      'UPDATE people SET state = ?, details = ?, version = version + 1, writer = ?, next_at = ?, failed = ? WHERE id = ? AND version = ?'
    ).bind(
      JSON.stringify(s),
      details,
      writer,
      due < Infinity ? due : null,
      due > now ? null : before.failed,
      id,
      before.version
    )
  ];
  const watchers = x => x.contacts.flatMap(c => c.user || []);
  if (watchers(s).join() !== watchers(before.state).join()) {
    work.push(env.DB.prepare(`DELETE FROM watchers WHERE owner = ? AND ${guard}`).bind(id, writer));
    for (const who of watchers(s))
      work.push(
        env.DB.prepare(`INSERT INTO watchers (owner, watcher) SELECT ?, ? WHERE ${guard}`).bind(id, who, writer)
      );
  }
  for (const what of [].concat(out.cancel || [])) work.push(cancelling(env, id, what, guard, writer));
  for (const m of out.messages || []) work.push(await adding(env, id, m, now, guard, writer));
  for (const text of out.events || [])
    work.push(
      env.DB.prepare(`INSERT INTO events (person, at, text) SELECT ?, ?, ? WHERE ${guard}`).bind(id, now, text, writer)
    );
  const done = await env.DB.batch(work);
  return done[0].meta.changes === 1;
}
// step changes the state. edit, if given, changes the private details in the same save.
export async function change(env, id, now, step, edit) {
  for (let i = 0; i < 10; i++) {
    const before = await load(env, id);
    if (!before) throw new Problem('That account no longer exists.', 409);
    const s = structuredClone(before.state),
      out = step(s);
    if (!out) return null;
    if (out.error) throw new Problem(out.error, 409);
    const after = out.state || s;
    let sealed;
    if (edit) {
      const details = await readDetails(env, before),
        was = JSON.stringify(details);
      edit(details, after, before.state);
      if (JSON.stringify(details) !== was) sealed = await sealDetails(env, details);
    }
    if (await save(env, before, after, out, now, sealed)) return out;
  }
  throw new Problem('The server is busy. Try again.', 503);
}
export const changeDetails = (env, id, now, edit) => change(env, id, now, () => ({}), edit);

// The app names each change, so it can safely send one again when it doesn't hear back.
export const seenBefore = (s, key) => !!key && !!s.keys?.includes(key);
export function once(s, key, step) {
  if (seenBefore(s, key)) return null;
  const out = step();
  if (typeof key === 'string' && key && key.length <= 64 && out && !out.error)
    s.keys = [...(s.keys || []), key].slice(-20);
  return out;
}

// Runs every step that is due.
export async function runDue(env, now) {
  const due = (
    await env.DB.prepare('SELECT id FROM people WHERE next_at <= ? ORDER BY next_at LIMIT ?')
      .bind(now, MOST_PEOPLE * 2)
      .all()
  ).results;
  // One person's problem must not stop anyone else's alerts.
  for (const { id } of due)
    try {
      await change(env, id, now, s => (nextStep(s) <= now ? advanceAll(s, now) : null));
    } catch (e) {
      console.error(id, e.stack || e);
      await failing(env, id, now).catch(x => console.error(id, x.stack || x));
    }
}
// Tells people whose contact can no longer be reached. Damaged records are left for the checks above to report.
export async function checkReach(env, now) {
  const on = await reachable(env),
    { results } = await env.DB.prepare(
      'SELECT id, state FROM people WHERE id IN (SELECT owner FROM watchers) ORDER BY id'
    ).all();
  for (const row of results)
    try {
      const s = readState(row);
      if (s && noteReach(s, on)) await change(env, row.id, now, x => noteReach(x, on));
    } catch (e) {
      console.error(row.id, e.stack || e);
    }
}
// Notes when a person's checks began to fail. The next good save clears it. If it lasts, they and whoever runs the server (the first account) are told once a day.
const FAILING_FOR = 3 * MIN;
async function failing(env, id, now) {
  const since = await env.DB.prepare('UPDATE people SET failed = COALESCE(failed, ?) WHERE id = ? RETURNING failed')
    .bind(now, id)
    .first('failed');
  if (since == null || now - since < FAILING_FOR) return;
  const runner = await env.DB.prepare('SELECT MIN(id) AS id FROM people').first('id');
  if (runner !== id)
    await tellOnce(
      env,
      runner,
      -id,
      [
        "One person's check-ins are not working",
        `The checks for account ${id} are failing, so nobody will be alerted for them. The server's log says why.`
      ],
      now
    );
  await tellOnce(
    env,
    id,
    -id,
    [
      'Your check-ins are not working',
      "The server can't run your checks, so nobody will be alerted for you. Tell someone you trust another way to reach you."
    ],
    now
  );
}
// When this person's checks began to fail, or 0. One bad minute doesn't count.
export const stuckSince = (row, now) => (row.failed && now - row.failed >= FAILING_FOR ? row.failed : 0);
export const countStuck = (env, now) =>
  env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE failed <= ?')
    .bind(now - FAILING_FOR)
    .first('n');

// Everyone this person is a contact for, with their state. Anyone whose record is damaged is left out.
export async function watchedBy(env, id) {
  const { results } = await env.DB.prepare(
    'SELECT id, name, state, failed FROM people WHERE id IN (SELECT owner FROM watchers WHERE watcher = ?) ORDER BY id'
  )
    .bind(id)
    .all();
  return results.flatMap(({ state, ...p }) => {
    const s = readState({ id: p.id, state }),
      contact = s?.contacts.find(c => c.user === id);
    return contact ? { ...p, state: s, contact } : [];
  });
}
export const eventsOf = async (env, id) =>
  (await env.DB.prepare('SELECT at, text FROM events WHERE person = ? ORDER BY id DESC LIMIT 60').bind(id).all())
    .results;
export const addEvent = (env, id, now, text) =>
  env.DB.prepare('INSERT INTO events (person, at, text) VALUES (?, ?, ?)').bind(id, now, text).run();

export const noteSeen = (env, id, now) =>
  env.DB.prepare('UPDATE people SET seen = ?1 WHERE id = ?2 AND seen < ?1 - 60000').bind(now, id).run();
export const pinOf = (env, id) => env.DB.prepare('SELECT pin FROM people WHERE id = ?').bind(id).first('pin');
export const setPin = (env, id, sealed) =>
  env.DB.prepare('UPDATE people SET pin = ? WHERE id = ?').bind(sealed, id).run();
export const setCode = (env, id, sealed) =>
  env.DB.prepare('UPDATE people SET code = ? WHERE id = ?').bind(sealed, id).run();
export const withCode = (env, sealed) =>
  env.DB.prepare('SELECT id, name FROM people WHERE code = ?').bind(sealed).first();
export const countPeople = env => env.DB.prepare('SELECT COUNT(*) AS n FROM people').first('n');
export const addPerson = (env, now, name, tz, code) =>
  env.DB.prepare("INSERT INTO people (name, code, pin, state, created) VALUES (?, ?, '', ?, ?) RETURNING id")
    .bind(name, code, JSON.stringify(blank(name, tz)), now)
    .first('id');

export const forgetPerson = (env, id) => [
  env.DB.prepare('DELETE FROM people WHERE id = ?').bind(id),
  env.DB.prepare('DELETE FROM events WHERE person = ?').bind(id),
  env.DB.prepare('DELETE FROM watchers WHERE owner = ?1 OR watcher = ?1').bind(id)
];
export const oldEvents = (env, old) => [env.DB.prepare('DELETE FROM events WHERE at < ?').bind(old)];
// The contacts in each record are the truth, and watchers is a copy of them that can be searched. Checked every minute, in case an older version of the server ran for a while.
// It writes only what is wrong. Damaged records keep what they had. migrations/0003_watchers.sql fills the table the same way.
const READABLE = "CASE WHEN json_valid(state) THEN state ELSE '{}' END",
  TRUE_WATCHERS = `SELECT p.id, json_extract(c.value, '$.user') FROM people p, json_each(${READABLE}, '$.contacts') c WHERE json_extract(c.value, '$.user') > 0`;
export const repairWatchers = env =>
  env.DB.batch([
    env.DB.prepare(
      `DELETE FROM watchers WHERE (owner, watcher) NOT IN (${TRUE_WATCHERS}) AND owner NOT IN (SELECT id FROM people WHERE json_type(${READABLE}, '$.contacts') IS NOT 'array')`
    ),
    env.DB.prepare(
      `INSERT INTO watchers (owner, watcher) SELECT * FROM (${TRUE_WATCHERS}) WHERE true EXCEPT SELECT owner, watcher FROM watchers`
    )
  ]);
