// Invitations, and what a code opens. Only this file reads or writes that table (invites).
import { codeSeal, tryLock } from './auth.js';
import { DAY, Problem } from './http.js';
import { getMeta } from './meta.js';
import { change, countPeople, withCode } from './people.js';
import { same } from './secrets.js';
import { between } from './tracks.js';

const LASTS = 7 * DAY;

// A code belongs to a person, an invitation, or (only while there is nobody yet) the first account.
export const findCode = (env, code, now, place) =>
  tryLock(
    env,
    `code:${place}`,
    now,
    20,
    async () => {
      const hash = await codeSeal(env, code);
      const [person, invite, first, people] = await Promise.all([
        withCode(env, hash),
        env.DB.prepare(
          "SELECT i.id, i.owner, i.name, i.status, p.name AS sender FROM invites i JOIN people p ON p.id = i.owner WHERE i.code = ? AND i.status IN ('sent', 'agreed') AND i.created > ?"
        )
          .bind(hash, now - LASTS)
          .first(),
        getMeta(env, 'code'),
        countPeople(env)
      ]);
      if (person) return { kind: 'person', ...person };
      if (invite) return { kind: 'invite', ...invite };
      return !people && first && same(first, hash) ? { kind: 'first', hash } : null;
    },
    'That code is not right, or it has run out.'
  );

export const answerInvite = (env, f, yes) =>
  env.DB.prepare('UPDATE invites SET status = ? WHERE id = ?')
    .bind(yes ? 'agreed' : 'declined', f.id)
    .run();
// An invitation works once, even if two people try it at the same moment.
export async function useInvite(env, f, person, now) {
  const used = await env.DB.prepare(
    "UPDATE invites SET status = 'joined' WHERE id = ? AND status IN ('sent', 'agreed')"
  )
    .bind(f.id)
    .run();
  if (!used.meta.changes) throw new Problem('That invitation has already been used.', 409);
  try {
    await change(env, f.owner, now, s => between.join(s, now, { person, name: f.name }));
  } catch (e) {
    await env.DB.prepare('UPDATE invites SET status = ? WHERE id = ?').bind(f.status, f.id).run();
    throw e;
  }
}
// Shown until they are used. One that has run out says so.
export async function invitesOf(env, owner, now) {
  const { results } = await env.DB.prepare(
    "SELECT id, name, status, created FROM invites WHERE owner = ? AND status IN ('sent', 'agreed', 'declined') ORDER BY id"
  )
    .bind(owner)
    .all();
  return results.map(i => ({
    ...i,
    status: i.status !== 'declined' && i.created <= now - LASTS ? 'expired' : i.status
  }));
}
export const addInvite = async (env, owner, name, code, now) =>
  env.DB.prepare('INSERT INTO invites (owner, name, code, created) VALUES (?, ?, ?, ?)')
    .bind(owner, name, await codeSeal(env, code), now)
    .run();
export const dropInvite = (env, owner, id) =>
  env.DB.prepare('DELETE FROM invites WHERE id = ? AND owner = ?').bind(id, owner).run();

export const forgetInvites = (env, id) => [env.DB.prepare('DELETE FROM invites WHERE owner = ?').bind(id)];
export const oldInvites = (env, old) => [env.DB.prepare('DELETE FROM invites WHERE created < ?').bind(old)];
