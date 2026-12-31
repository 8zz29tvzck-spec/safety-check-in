# If I Go Quiet alert server, private test

Runs the real timers and alert rules for a small group (up to 10 people). Alerts go out as phone notifications. It sends no texts, makes no calls and never contacts emergency services.

Each person has their own sign-in code and PIN. A contact is added only when they accept an invitation, which the inviter sends from their own phone: the server never contacts anyone who hasn't joined. A real contact's alerts go to their own phone. If one isn't opened after `textAfter` minutes, a second notification follows. Contacts can also be pretend ones, whose messages come to the user, labelled TEST.

In `src/`:

- `rules.js`: the timings (`TIMING`), the wording (`WORDS`) and the alert steps. Change these here.
- `tracks.js`: lets one timer run beside the usual check-ins, using the same steps. Records from older versions are brought up to date here.
- `allowed.js`: the one table of what can be done when, and what needs the PIN. The server refuses by it, and the app hides buttons by it.
- `worker.js`: receives each request and runs the one-minute timer. `handlers.js` has one short function for each thing the app can ask.
- `people.js`, `outbox.js`, `invites.js`, `phones.js`, `auth.js`, `vault.js`, `meta.js`: each looks after its own part of the database: people and who watches whom, messages, invitations, phones, sign-in and PINs, private details, and the server's own notes.
- `views.js`: what each screen is told. `push.js`: encrypts and signs phone notifications.
- `files.js`, `pages/`, `files/`: the check-in app, the page a contact sees, the icons and the font. Nothing is loaded from another site.

Elsewhere:

- `migrations/`: the database, as numbered changes. To change it, add the next number. Never edit one that has been used. Each change must leave the Worker before it working, so a rollback is safe.
- `wrangler.jsonc`: where and how it runs. `new-copy.mjs`: makes the secrets for a new copy.

`npm ci`, then `npm test` for the rules and the server, and `npm run e2e` for the screens in a real browser (the first time, run `npx playwright install chromium`). `npm run build` writes `dist/worker.js`. `npm run format` tidies the code. All of these run on every pull request.

Each test starts its own server or its own record, so any one can run alone. `random-walk.test.js` lives through 400 made-up histories and checks the promises that must always hold. For other histories, set `WALK_SEED` and `WALK_COUNT` (up to about 1,500 at a time).

A contact keeps the same `id` for good. It is never given to someone else, because alerts and links refer to it.

It runs on a Cloudflare Worker with a D1 database, a one minute timer, and two secrets: `APP_SECRET` (random text) and `VAPID_KEY` (a P-256 private key as JSON). Changing either one breaks sign-in or notifications for everyone. Sign-in and invitation codes are stored only as keyed hashes. Emergency details (with an optional mobile number for the Call button), notes and trip plans are encrypted with a key made from `APP_SECRET`, and a contact's page gets them only during an alert. Keep keys, codes, names and phone numbers out of this repository.

A check-in made up to an hour early (`EARLY` in `rules.js`) counts as the next one.

"Get help now" alerts every contact at once, unless the person chooses to go in order under Settings. If nobody responds, contacts are reminded one at a time. A missed check-in always goes in order.

A quick test ends by itself after 15 minutes, and the usual check-ins come back as they were. Each change the app makes carries a `key`, so sending it again changes nothing.

If the contact who is handling an alert drops out or stops answering, everyone who was told they were handling it hears about it. If a contact's notifications stop, the person gets one message.

Messages can be up to a minute late because the timer runs once a minute. If a message fails it is tried again for two hours.

Messages, activity and invitations are deleted after 30 days, and a phone's sign-in a year after it was last used, unless it still gets notifications. This runs once a day.

## Put a change live

Do this when nobody has an alert on. From this folder, signed in with `npx wrangler login`:

1. `npx wrangler deployments list` and note the version that is live now.
2. `npx wrangler d1 migrations apply DB --remote`, if there is a new file in `migrations/`.
3. `npm run deploy`. It runs the tests first.
4. Two minutes later, open `/health` on the server's address. It should say `ok`.

## Go back

- **The code:** `npx wrangler rollback <version>`, with the version you noted. The database stays as it is, which is safe. Do this when nobody has an alert on: versions before contacts had permanent ids can show the wrong contact's name in an alert that is already running, if the list of contacts has changed.
- **The database, only if its data was damaged:** `npx wrangler d1 time-travel restore check-in-test --timestamp <time>`. This loses everything saved since that time, including check-ins, so ask everyone to check in again. The free plan goes back 7 days.

## Set up a new copy

For trying changes away from the live test. The copy has its own address, people, codes and secrets. It uses one of the five timers on Cloudflare's free plan, and shares its daily limits with the live server. `wrangler.jsonc` has a place for one copy, called `staging`.

1. `npm ci`, then `npx wrangler login`.
2. `npx wrangler d1 create check-in-staging`. Paste the id it shows into `wrangler.jsonc`, under `staging`.
3. `npx wrangler d1 migrations apply DB --env staging --remote`
4. `node new-copy.mjs`. Keep the code it shows.
5. `npx wrangler deploy --env staging --secrets-file new-copy/secrets.json`. It shows the new address.
6. `npx wrangler d1 execute DB --env staging --remote --file new-copy/code.sql`
7. Delete the `new-copy` folder. Open the address and enter the code.

After that, `npx wrangler deploy --env staging` updates it.

## If something is wrong

- `/health` says `ok`, or that the timer has stopped or some checks are failing. It says nothing about anyone. `.github/workflows/monitor.yml` checks it from outside about every 15 minutes, once the repository secret `HEALTH_URL` holds its full address.
- If one person's checks fail for three minutes, they get a notification, their contacts see it in the app, and the first account (whoever runs the server) is told the account number.
- Errors are in the Worker's logs in Cloudflare. Requests are not logged.
