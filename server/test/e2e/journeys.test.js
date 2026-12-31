// The journeys where a wrong screen could harm someone, in a real browser against the real Worker.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { chromium } from 'playwright';
import { CODE, PIN, start } from '../helpers/rig.js';

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser.close());
// A phone with the app on it. Notifications are pretend, because browsers without a screen can't receive them.
async function open(r, zone = 'Australia/Sydney') {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: zone,
    locale: 'en-AU',
    serviceWorkers: 'block'
  });
  context.on('request', x => r.asked.push(new URL(x.url()).origin));
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const p = await context.newPage(),
    errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.errors = errors;
  r.phones.push(p);
  p.press = name => p.getByRole('button', { name, exact: true }).click();
  p.api = (name, body) =>
    p.evaluate(
      ([n, b]) =>
        fetch(
          `/api/${n}`,
          b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}
        ).then(x => x.json()),
      [name, body]
    );
  p.home = async () => {
    await p.goto(r.base);
    await p.locator('#screen h1').waitFor();
  };
  return p;
}
async function alex(r, zone) {
  const p = await open(r, zone);
  await p.home();
  await p.api('setup', { code: CODE, pin: PIN, name: 'Alex', time: '09:00', grace: 30, tz: 'Australia/Sydney' });
  await p.home();
  return p;
}
const heading = (p, text) => p.getByRole('heading', { level: 1, name: text }).waitFor({ timeout: 15000 });
const using = (name, f) =>
  test(name, { timeout: 60000 }, async () => {
    const r = await start();
    r.phones = [];
    r.asked = [];
    try {
      await f(r);
      for (const p of r.phones) assert.deepEqual(p.errors, []);
      assert.deepEqual([...new Set(r.asked)], [r.base]); // nothing comes from another site
    } finally {
      for (const p of r.phones) await p.context().close();
      await r.end();
    }
  });

// Each journey has its own server and database, so they run side by side.
describe('journeys', { concurrency: 4 }, () => {
  using('someone signs up with their code and sees their next check-in', async r => {
    const p = await open(r);
    await p.home();
    await p.getByLabel('Your code').fill(CODE);
    await p.press('Continue');
    await p.getByLabel('Your first name').fill('Alex');
    await p.getByLabel('Choose a PIN').fill(PIN);
    await p.getByLabel('Type the PIN again').fill(PIN);
    await p.press('Set up');
    await heading(p, /9:00 am/);
    assert.equal((await p.api('status')).name, 'Alex');
    assert.equal(await p.getByText('0', { exact: true }).count(), 0);
  });
  using("help can be asked for from a quick test's alert, and the contact sees a real one", async r => {
    const p = await alex(r);
    await p.api('act', { action: 'quickTest' });
    await r.minutes(6);
    await p.home();
    await heading(p, /Kim has been alerted/);
    await p.press('Get help now');
    await p.press('Yes, alert them now');
    await p.getByText('You asked for help. This screen updates').waitFor();
    const d = await p.api('status');
    assert.equal(d.main.sos, true);
    assert.equal(d.main.quick, false);
    const c = await open(r);
    await c.goto(r.base + d.messages.find(m => /needs help/.test(m.title)).link);
    await heading(c, 'Alex asked for help');
    assert.equal(await c.getByText('Nothing is wrong').count(), 0);
  });
  using('help can be asked for after a missed check-in, then answered with the PIN', async r => {
    const p = await alex(r);
    await r.setNow((await p.api('status')).main.due - 11 * 60000);
    await r.minutes(42);
    await p.home();
    await p.press('Get help now');
    await p.press('Yes, alert them now');
    await p.getByText('You asked for help. This screen updates').waitFor();
    assert.equal(await p.getByRole('button', { name: 'Get help now' }).count(), 0);
    await p.press("I'm OK, check in");
    await p.getByLabel('PIN', { exact: true }).fill(PIN);
    await p.press('Continue');
    await heading(p, "You're checked in");
  });
  using('a check-in less than an hour early counts, and Home says from when', async r => {
    const p = await alex(r),
      { due } = (await p.api('status')).main;
    await p.getByText('Tap from 8:00 am to do this check-in early').waitFor();
    await r.setNow(due - 40 * 60000);
    await p.home();
    await p.getByText('Tap now and this check-in is done').waitFor();
    await p.press("I'm OK");
    await p.getByText('Your next check-in is tomorrow, 9:00 am').waitFor();
    assert.equal((await p.api('status')).main.due, due + 864e5);
  });
  using('someone chooses who Get help now alerts, and the screens say the same', async r => {
    const p = await alex(r);
    await p.press('Get help now');
    await p.getByText('We will alert Kim and Jordan at once').waitFor();
    await p.goto(`${r.base}/#settings`);
    await p.getByRole('button', { name: /^Who Get help now alerts/ }).click();
    await heading(p, 'Who does Get help now alert?');
    await p.getByRole('button', { name: /^In order/ }).click();
    await p.press('Save');
    await p.getByLabel('PIN', { exact: true }).fill(PIN);
    await p.press('Continue');
    await p.getByText('Contacts in order').waitFor();
    await p.home();
    await p.press('Get help now');
    await p.getByText('If there is no answer, we try Jordan').waitFor();
    await p.press('Yes, alert them now');
    await heading(p, 'Kim has been alerted');
  });
  using('a call for help whose reply is lost is checked, sent once, and shown as sent', async r => {
    const p = await alex(r);
    let lost = 0;
    await p.route('**/api/act', async x => {
      if (lost++) return x.continue();
      await x.fetch();
      await x.abort();
    });
    await p.press('Get help now');
    await p.press('Yes, alert them now');
    await heading(p, 'Kim and Jordan have been alerted');
    assert.equal(lost, 2);
    assert.equal(await p.getByText('nothing has changed').count(), 0);
    assert.equal(await r.db.prepare("SELECT COUNT(*) n FROM outbox WHERE kind = 'sos'").first('n'), 2); // Kim and Jordan, once each
  });
  using('a later call for help is never mistaken for a repeat of an earlier one', async r => {
    const p = await alex(r);
    await p.route('**/api/act', async x => {
      await x.fetch();
      await x.abort();
    });
    const help = async () => {
      await p.press('Get help now');
      await p.press('Yes, alert them now');
      await heading(p, 'Kim and Jordan have been alerted');
    };
    await help();
    await p.unroute('**/api/act');
    await p.api('act', { action: 'checkIn', pin: PIN });
    await heading(p, /9:00 am/);
    await help();
    assert.equal(await r.db.prepare("SELECT COUNT(*) n FROM outbox WHERE kind = 'sos'").first('n'), 4);
  });
  using('with no connection the app never claims to know what happened', async r => {
    const p = await alex(r);
    await p.press('Get help now');
    await p.route('**/api/**', x => x.abort());
    await p.press('Yes, alert them now');
    await p.getByText("We can't tell if that went through").waitFor({ timeout: 15000 });
    assert.match(await p.locator('#problem').textContent(), /call someone now/);
    await p.unroute('**/api/**');
    await p.getByText('You are connected again').waitFor({ timeout: 15000 });
    await heading(p, /9:00 am/);
  });
  using('a contact is told when their page is out of date, and when it is not any more', async r => {
    const p = await alex(r),
      d = await p.api('act', { action: 'sos' }),
      c = await open(r);
    await c.goto(r.base + d.messages.find(m => m.link !== '/').link);
    await heading(c, 'Alex asked for help');
    await c.context().setOffline(true);
    await c.getByText(/may be out of date\. Last updated .*9:00/).waitFor({ timeout: 15000 });
    await p.api('act', { action: 'checkIn', pin: PIN });
    await c.context().setOffline(false);
    await heading(c, 'Alex is safe');
    assert.equal(await c.getByText('may be out of date').count(), 0);
  });
  using('a contact handles an alert, then says the person is safe', async r => {
    const p = await alex(r),
      d = await p.api('act', { action: 'sos' }),
      c = await open(r);
    await c.goto(r.base + d.messages.find(m => m.link !== '/').link);
    await c.press("I'm handling it");
    await heading(c, 'You are handling this');
    await c.press('Alex is safe');
    await c.press('Yes, they are safe');
    await heading(c, 'Alex is safe');
    await c.getByRole('button', { name: 'Undo, they may not be safe' }).waitFor();
    assert.equal((await p.api('status')).main.live, false);
  });
  using('a phone whose notifications are not linked to it links itself', async r => {
    const sub = {
      endpoint: `${r.pushOrigin}/mine`,
      keys: {
        p256dh: crypto.createECDH('prime256v1').generateKeys('base64url'),
        auth: crypto.randomBytes(16).toString('base64url')
      }
    };
    const p = await open(r);
    await p.context().addInitScript(s => {
      const reg = { pushManager: { getSubscription: async () => ({ toJSON: () => s }) } };
      Object.defineProperty(navigator, 'serviceWorker', {
        value: { register: async () => reg, ready: Promise.resolve(reg), addEventListener() {} }
      });
      window.Notification = class {
        static permission = 'granted';
      };
    }, sub);
    await p.home();
    await p.api('setup', { code: CODE, pin: PIN, name: 'Alex', time: '09:00', grace: 30, tz: 'Australia/Sydney' });
    const linked = p.waitForResponse(/api\/subscribe/);
    await p.home();
    await linked;
    assert.equal((await p.api('status')).linked, true);
  });
  using('someone whose phone is in another time zone is asked, and can move their check-ins there', async r => {
    const p = await alex(r, 'Australia/Perth');
    await p.getByText('Your phone is on Perth time').waitFor();
    await p.press('Change to Perth time');
    await p.getByRole('button', { name: /Perth time/, pressed: true }).waitFor();
    await p.press('Save');
    await p.getByLabel('PIN', { exact: true }).fill(PIN);
    await p.press('Continue');
    await p.getByText('Schedule saved.').waitFor();
    const d = await p.api('status');
    assert.equal(d.tz, 'Australia/Perth');
    await p.home();
    await heading(p, /9:00 am/);
    assert.equal(await p.getByText('Your phone is on').count(), 0);
  });
  using('someone can keep their usual time zone while away, and is not asked again', async r => {
    const p = await alex(r, 'Australia/Perth');
    await p.press('Keep Sydney time');
    await p.getByText('Your phone is on').waitFor({ state: 'detached' });
    await p.home();
    assert.equal(await p.getByText('Your phone is on').count(), 0);
    await p.goto(`${r.base}/#schedule`);
    await p.reload();
    await p.getByRole('button', { name: /Sydney time/, pressed: true }).waitFor(); // saving other changes doesn't move it
    assert.equal((await p.api('status')).tz, 'Australia/Sydney');
  });
  using('a phone that keeps the same time as the check-ins is not asked about its time zone', async r => {
    const p = await alex(r, 'Australia/Melbourne');
    await heading(p, /9:00 am/);
    assert.equal(await p.getByText('Your phone is on').count(), 0);
  });
  using('a contact sees the trip plan and the note when a check-in is missed during a timer', async r => {
    const p = await alex(r),
      { due } = (await p.api('status')).main;
    await r.setNow(due - 5 * 60000);
    await p.api('act', { action: 'startTimer', minutes: 60, plan: 'River track', more: 'Blue car' });
    await p.api('note', { text: 'Phone is low' });
    await r.minutes(36);
    const c = await open(r);
    await c.goto(r.base + (await p.api('status')).messages.find(m => /missed a check-in/.test(m.title)).link);
    await heading(c, 'Alex missed a check-in');
    await c.getByText('River track. Blue car. The timer was set to end').waitFor();
    await c.getByText('Phone is low').waitFor();
  });
  using('someone whose checks are failing is told on their home screen', async r => {
    const p = await alex(r);
    await r.db
      .prepare('UPDATE people SET failed = ?')
      .bind(r.now - 10 * 60000)
      .run();
    await p.home();
    await p.getByText('Your check-ins are not working').waitFor();
  });
  using('someone whose record cannot be read is told so, not that they are offline', async r => {
    const p = await alex(r);
    await r.db.prepare("UPDATE people SET state = '{'").run();
    await p.goto(r.base);
    await p.getByText(/nobody will be alerted by them/).waitFor();
    assert.equal(await p.getByText('No connection').count(), 0);
  });
  using('someone whose record is damaged while the app is open is told so too', async r => {
    const p = await alex(r);
    await r.db.prepare("UPDATE people SET state = '{'").run();
    await p.getByText(/nobody will be alerted by them/).waitFor({ timeout: 15000 });
    assert.equal(await p.getByText('No connection').count(), 0);
  });
  using('a lost phone can be signed out from Settings', async r => {
    const p = await alex(r),
      lost = await alex(r);
    await p.goto(`${r.base}/#account`);
    await p.reload();
    await p.press('Sign out the other phone');
    await p.getByLabel('PIN', { exact: true }).fill(PIN);
    await p.press('Continue');
    await p.getByText('Signed out.').waitFor();
    await lost.reload();
    await lost.getByLabel('Your code').waitFor();
  });
});
