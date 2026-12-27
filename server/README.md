# Alert server, private test

Runs the real timers and alert rules for one person. Every message, including the ones meant for contacts, goes only to that person's own phone as a notification. It sends no texts, makes no calls and never contacts emergency services.

Contacts marked `app: true` get a notification first, and a text only if they haven't opened it after `textAfter` minutes. Others get a text straight away. In this test both kinds arrive as notifications labelled TEST.

- `src/rules.js`: the timings (`TIMING`), the wording (`WORDS`) and the alert steps. Change these here.
- `src/tracks.js`: lets one timer run beside the usual check-ins, using the same steps.
- `src/worker.js`: saves the state, sends the messages, serves the pages. A timer runs it every minute.
- `src/push.js`: encrypts and signs phone notifications.
- `src/app.*`, `src/contact.*`: the check-in screen and the page a contact sees.
- `schema.sql`: the database.

`npm install`, then `npm test`. `npm run build` writes `dist/worker.js`.

It runs on a Cloudflare Worker with a D1 database bound as `DB`, a one minute cron trigger, and two secrets: `APP_SECRET` (random text) and `VAPID_KEY` (a P-256 private key as JSON). The one-time setup code is stored only as a keyed hash in the `meta` table. Emergency details, notes and trip plans are encrypted with a key made from `APP_SECRET`, and a contact's page gets them only during an alert. Keep keys, codes, names and phone numbers out of this repository.

Messages can be up to a minute late because the timer runs once a minute. If a message fails it is tried again for two hours.
