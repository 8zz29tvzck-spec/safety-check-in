// What the app can ask for. Each entry is one address under /api/.
import { act, isAction, needsPin, refusal } from './allowed.js';
import { changePin, checkPin, codeSeal, goodPin, newCode, placeOf, savePin, showCode } from './auth.js';
import { Problem, json } from './http.js';
import { addInvite, answerInvite, dropInvite, findCode, forgetInvites, invitesOf, useInvite } from './invites.js';
import { forgetMessages } from './outbox.js';
import {
  MOST_PEOPLE,
  addEvent,
  addPerson,
  change,
  changeDetails,
  countPeople,
  forgetPerson,
  load,
  once,
  seenBefore,
  setCode,
  watchedBy
} from './people.js';
import { forgetPhones, setCookie, signIn, signOutOne, signOutOthers, subscribe } from './phones.js';
import { goodZone } from './rules.js';
import { oneLine, words } from './text.js';
import { MOST_CONTACTS, addContact, anyLive, between, planNeeded } from './tracks.js';
import { LIMITS } from './vault.js';
import { homeView } from './views.js';

const nameOr = (v, fallback) => oneLine(v, 30) || fallback;
async function newAccount(env, now, { name, tz, hash, pin }) {
  if (!goodZone(tz)) throw new Problem('Your time zone was not recognised.');
  const id = await addPerson(env, now, name, tz, hash);
  await savePin(env, id, pin);
  return id;
}
const removePerson = (env, id) =>
  env.DB.batch([forgetPerson, forgetPhones, forgetInvites, forgetMessages].flatMap(forget => forget(env, id)));

// These work before signing in. Each one needs a code.
export const beforeSignIn = {
  async lookup(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    return json(
      f.kind === 'invite'
        ? { kind: 'invite', from: f.sender, name: f.name, agreed: f.status === 'agreed' }
        : { kind: f.kind }
    );
  },
  async answer(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    if (f.kind !== 'invite') throw new Problem('That code is not an invitation.');
    await answerInvite(env, f, b.yes);
    if (f.status !== (b.yes ? 'agreed' : 'declined'))
      await addEvent(
        env,
        f.owner,
        now,
        b.yes
          ? `${f.name} agreed to be your contact, and still needs to set up the app`
          : `${f.name} declined your invitation`
      );
    return json({ ok: true });
  },
  async setup(env, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    goodPin(b.pin);
    if (f.kind === 'person') {
      await checkPin(env, f.id, b.pin, now);
      return signIn(env, req, f.id, now);
    }
    if (f.kind === 'first') {
      const id = await newAccount(env, now, { name: nameOr(b.name, 'You'), tz: b.tz, hash: f.hash, pin: b.pin });
      try {
        await change(env, id, now, s => {
          addContact(s, { name: 'Kim', app: true });
          addContact(s, { name: 'Jordan', app: false });
          return act(s, 'begin', now, { time: b.time || '09:00', grace: b.grace || 30 });
        });
      } catch (e) {
        await removePerson(env, id);
        throw e;
      }
      return signIn(env, req, id, now);
    }
    if (f.status !== 'agreed') throw new Problem('Accept the invitation first.');
    if ((await countPeople(env)) >= MOST_PEOPLE) throw new Problem('This test is full.', 409);
    // The invitation code was shared, so the new person gets a private code of their own.
    const code = newCode(),
      id = await newAccount(env, now, {
        name: nameOr(b.name, f.name),
        tz: b.tz,
        hash: await codeSeal(env, code),
        pin: b.pin
      });
    try {
      await useInvite(env, f, id, now);
    } catch (e) {
      await removePerson(env, id);
      throw e;
    }
    return signIn(env, req, id, now, { code: showCode(code) });
  }
};

// These need a signed-in phone. Each answers with the whole home screen unless it returns something else.
export const afterSignIn = {
  async subscribe(env, me, b, now) {
    await subscribe(env, me, b, now);
  },
  async act(env, { person: id }, b, now) {
    const name = b.action;
    if (!isAction(name)) throw new Problem('Unknown action.');
    const first = (await load(env, id)).state,
      withPin = needsPin(first, name);
    if (seenBefore(first, b.key)) return;
    const refused = refusal(first, name, now);
    if (refused) throw new Problem(refused, 409);
    if (withPin && !b.pin) return json({ needsPin: true });
    if (withPin) await checkPin(env, id, b.pin, now);
    const plan = words(b.plan, 200),
      more = words(b.more, 300);
    await change(
      env,
      id,
      now,
      s =>
        once(s, b.key, () =>
          needsPin(s, name) && !withPin
            ? { error: 'Your contacts have just been alerted. Check in again with your PIN.' }
            : act(s, name, now, b)
        ),
      (d, s, before) => {
        if (name === 'startTimer') {
          d.plan = plan;
          d.more = more;
          if (b.keep && plan)
            d.saved = [
              { name: plan, more, minutes: +b.minutes },
              ...(d.saved || []).filter(x => x.name !== plan)
            ].slice(0, 5);
        }
        // A note lasts until the next check-in, and a trip plan until its timer is over.
        if (name === 'checkIn' && s.run !== before.run) delete d.note;
        if (!planNeeded(s)) {
          delete d.plan;
          delete d.more;
        }
      }
    );
  },
  async details(env, { person: id }, b, now) {
    await changeDetails(env, id, now, d => {
      delete d.lost;
      for (const k in LIMITS) d[k] = words(b[k], LIMITS[k]);
    });
  },
  async note(env, { person: id }, b, now) {
    const text = words(b.text, 300);
    await changeDetails(env, id, now, d => {
      if (text) d.note = { text, at: now };
      else delete d.note;
    });
  },
  async forgetTimer(env, { person: id }, b, now) {
    await changeDetails(env, id, now, d => {
      d.saved = (d.saved || []).filter(x => x.name !== b.name);
    });
  },
  async pin(env, { person: id }, b, now) {
    await changePin(env, id, b.pin, b.next, now);
  },
  // A new code is for a lost phone or a code someone has seen, so it signs every other phone out.
  async newCode(env, me, b, now) {
    const id = me.person;
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, id, b.pin, now);
    const code = newCode();
    await setCode(env, id, await codeSeal(env, code));
    await signOutOthers(env, me);
    return json({ ...(await homeView(env, me, now)), code: showCode(code) });
  },
  async signOut(env, me, b, now) {
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, me.person, b.pin, now);
    await signOutOne(env, me, +b.device || 0);
  },
  // The server never sends an invitation. The user shares the link themselves.
  async invite(env, me, b, now) {
    const id = me.person;
    const name = oneLine(b.name, 20),
      s = (await load(env, id)).state,
      code = newCode();
    if (!name) throw new Problem('Enter their first name.');
    const waiting = (await invitesOf(env, id, now)).filter(i => ['sent', 'agreed'].includes(i.status));
    if ([...s.contacts, ...waiting].some(c => c.name.toLowerCase() === name.toLowerCase()))
      throw new Problem('You already have a contact or invitation with that name.');
    if (s.contacts.length + waiting.length >= MOST_CONTACTS)
      throw new Problem(`You can have up to ${MOST_CONTACTS} contacts. Remove one first.`);
    await addInvite(env, id, name, code, now);
    return json({ ...(await homeView(env, me, now)), invited: { name, code: showCode(code), path: `/join#${code}` } });
  },
  async uninvite(env, { person: id }, b) {
    await dropInvite(env, id, +b.id || 0);
  },
  // For someone who already has the app.
  async accept(env, { person: id }, b, now, req) {
    const f = await findCode(env, b.code, now, await placeOf(env, req));
    if (f.kind !== 'invite') throw new Problem('That code is not an invitation.');
    if (f.owner === id) throw new Problem('That is your own invitation. Send it to someone else.');
    await useInvite(env, f, id, now);
  },
  async leave(env, { person: id }, b, now) {
    await change(env, +b.id || 0, now, s => between.leave(s, now, { person: id }));
  },
  async ask(env, { person: id }, b, now) {
    await change(env, +b.id || 0, now, s => between.ask(s, now, { person: id }));
  },
  async erase(env, { person: id }, b, now) {
    if (!b.pin) return json({ needsPin: true });
    await checkPin(env, id, b.pin, now);
    if (anyLive((await load(env, id)).state)) throw new Problem('An alert is active. Check in first.', 409);
    for (const p of await watchedBy(env, id)) await change(env, p.id, now, s => between.leave(s, now, { person: id }));
    // Real contacts are told they are no longer needed. Those messages outlive the account.
    if ((await load(env, id)).state.contacts.some(c => c.user)) {
      await change(env, id, now, s => act(s, 'contacts', now, { list: s.contacts.filter(c => !c.user) }));
    }
    await removePerson(env, id);
    return json({ setup: true }, 200, { 'set-cookie': setCookie('', 0) });
  }
};
