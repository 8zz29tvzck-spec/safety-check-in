// Small phones and large text. The buttons that matter in an alert are on the screen without scrolling, and words stay whole.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { CODE, PIN, start } from '../helpers/rig.js';

const FONT = fileURLToPath(new URL('../../../fonts/figtree.woff2', import.meta.url));
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser.close());

// [width, height, the phone's text size]. An iPhone's usual size is 17. The app stops at 28.
const PHONES = [
  [320, 568, 17],
  [320, 568, 28],
  [390, 844, 17],
  [390, 844, 28]
];
async function open(r, [width, height, text]) {
  const context = await browser.newContext({
    viewport: { width, height },
    timezoneId: 'Australia/Sydney',
    locale: 'en-AU',
    serviceWorkers: 'block'
  });
  // The app's own font, from this repository, so words are as wide as people see them.
  await context.route(/github\.io/, x =>
    x.request().url().endsWith('.woff2')
      ? x.fulfill({ path: FONT, contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' } })
      : x.abort()
  );
  const p = await context.newPage();
  r.contexts.push(context);
  await (await context.newCDPSession(p)).send('Page.setFontSizes', { fontSizes: { standard: text } });
  p.api = (name, body) =>
    p.evaluate(
      ([n, b]) =>
        fetch(
          `/api/${n}`,
          b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}
        ).then(x => x.json()),
      [name, body]
    );
  p.show = async (path = '/') => {
    await p.goto('about:blank');
    await p.goto(r.base + path);
    await p.locator('h1:visible').first().waitFor();
    assert.ok(await p.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Figtree'))));
  };
  return p;
}
async function onScreen(p, name, b = p.getByRole('button', { name, exact: true })) {
  const box = await b.boundingBox(),
    { height } = p.viewportSize();
  assert.ok(
    box.y >= 0 && box.y + box.height <= height,
    `"${name}" ends at ${Math.round(box.y + box.height)} of ${height}`
  );
  // Nothing else is on top of it.
  assert.ok(
    await b.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }),
    `"${name}" is covered`
  );
}
// Words broken across two lines, text outside its button, and pages that scroll sideways.
const faults = p =>
  p.evaluate(() => {
    const out = document.documentElement.scrollWidth > innerWidth ? ['scrolls sideways'] : [],
      walk = document.createTreeWalker(document.querySelector('dialog[open]') || document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      const el = n.parentElement,
        button = el.closest('button')?.getBoundingClientRect();
      if (!n.data.trim() || !el.checkVisibility()) continue;
      for (const m of n.data.matchAll(/[\p{L}\d'’]+/gu)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        const at = [...r.getClientRects()];
        if (new Set(at.map(x => Math.round(x.top))).size > 1) out.push(`splits "${m[0]}"`);
        if (button && at.some(x => x.bottom > button.bottom + 1 || x.top < button.top - 1))
          out.push(`"${m[0]}" is outside its button`);
      }
    }
    return [...new Set(out)];
  });

describe('small screens and large text', { concurrency: 2 }, () => {
  for (const phone of PHONES)
    test(phone.join(' x '), { timeout: 60000 }, async () => {
      const r = await start();
      r.contexts = [];
      try {
        const p = await open(r, phone);
        await p.show();
        await p.api('setup', {
          code: CODE,
          pin: PIN,
          name: 'Christopher',
          time: '09:00',
          grace: 30,
          tz: 'Australia/Sydney'
        });
        await p.api('details', {
          phone: '0400 000 000',
          addr: '12 Woolloomooloo Street',
          med: 'Anaphylaxis to peanuts',
          access: 'Key under the frangipani',
          care: ''
        });
        for (const page of ['/', '/#details', '/#notifications', '/#steps', '/#settings']) {
          await p.show(page);
          assert.deepEqual(await faults(p), [], page);
        }

        await r.setNow((await p.api('status')).main.due - 11 * 60000);
        await r.minutes(13);
        await p.show();
        for (const b of ["I'm OK, check in", 'Get help now']) await onScreen(p, b);
        if (phone[2] === 17) await onScreen(p, 'the countdown', p.locator('#count'));
        await r.minutes(24);
        await p.show();
        await p.getByText('Last warning').waitFor();
        assert.deepEqual(await faults(p), [], 'last warning');
        for (const b of ["I'm OK, check in", 'Get help now']) await onScreen(p, b);
        await p.getByRole('button', { name: 'I need more time' }).click();
        await p.getByRole('heading', { name: 'Need more time?' }).waitFor();

        await r.minutes(10);
        const link = (await p.api('status')).messages.find(m => m.link !== '/').link,
          c = await open(r, phone);
        await c.show(link);
        await onScreen(c, "I'm handling it");
        // Only pretend contacts get the note, which takes the room Call has on a small phone.
        await c.locator('#testNote').evaluate(el => {
          el.style.display = 'none';
        });
        await onScreen(c, 'Call Christopher', c.locator('#call'));
        assert.deepEqual(await faults(c), [], 'contact');
        await c.getByRole('button', { name: 'Christopher is safe' }).click();
        assert.deepEqual(await faults(c), [], 'are they safe');
        await c.getByRole('button', { name: 'Not yet, keep the alert on' }).click();
        await c.getByRole('button', { name: "I can't help right now" }).click();
        await c.getByText("You said you can't help").waitFor();
      } finally {
        for (const x of r.contexts) await x.close();
        await r.end();
      }
    });
});
