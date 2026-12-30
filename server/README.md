# If I Go Quiet alert server, private test

Runs the real timers and alert rules for a small group (up to 10 people). Alerts go out as phone notifications. It sends no texts, makes no calls and never contacts emergency services.

Each person has their own sign-in code and PIN. A contact is added only when they accept an invitation, which the inviter sends from their own phone: the server never contacts anyone who hasn't joined. A real contact's alerts go to their own phone. If one isn't opened after `textAfter` minutes, a second notification follows. Contacts can also be pretend ones, whose messages come to the user, labelled TEST.

- `src/rules.js`: the timings (`TIMING`), the wording (`WORDS`) and the alert steps. Change these here.
- `src/tracks.js`: lets one timer run beside the usual check-ins, using the same steps.
- `src/worker.js`: saves the state, sends the messages, serves the pages. A timer runs it every minute.
- `src/push.js`: encrypts and signs phone notifications.
- `src/app.*`, `src/contact.*`: the check-in screen and the page a contact sees.
- `schema.sql`: the database. `migrate.sql` moves the first, one person version to it.

`npm install`, then `npm test`. `npm run build` writes `dist/worker.js`.

It runs on a Cloudflare Worker with a D1 database bound as `DB`, a one minute cron trigger, and two secrets: `APP_SECRET` (random text) and `VAPID_KEY` (a P-256 private key as JSON). Sign-in and invitation codes are stored only as keyed hashes. For a new install, put the first code's hash in the `meta` table as `code`. Emergency details (with an optional mobile number for the Call button), notes and trip plans are encrypted with a key made from `APP_SECRET`, and a contact's page gets them only during an alert. Keep keys, codes, names and phone numbers out of this repository.

Messages can be up to a minute late because the timer runs once a minute. If a message fails it is tried again for two hours.

A quick test stops by itself after 20 minutes, so a forgotten one never takes the place of a real check-in. `node test/fuzz.mjs 1 4000` tries random histories and checks that somebody always gets a real alert when a person goes quiet.

`/api/health` answers 200 while the timer is running and nobody is stuck, and 503 if not. It says nothing about anyone. Something outside Cloudflare should ask it, because a stopped server can't report itself: `.github/workflows/watch.yml` does, every ten minutes, once the repository has a secret named `ALERT_HEALTH_URL`. GitHub can run late, and turns schedules off after 60 days without a change to the repository, so use a proper monitoring service before launch.
