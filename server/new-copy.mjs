// Makes the secrets and the first sign-in code for a new copy of the server. Run once for each copy, never for one that is already in use.
import { createHmac, generateKeyPairSync, randomBytes, randomInt } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
const APP_SECRET = randomBytes(32).toString('base64url'),
  LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // the same letters as newCode in src/auth.js
const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const VAPID_KEY = JSON.stringify(
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
);
await mkdir('new-copy'); // stops here if there is one already, so nothing is overwritten
await writeFile('new-copy/secrets.json', JSON.stringify({ APP_SECRET, VAPID_KEY }), { mode: 0o600 });
await writeFile(
  'new-copy/code.sql',
  `INSERT INTO meta (k, v) VALUES ('code', '${createHmac('sha256', APP_SECRET).update(`code:${code}`).digest('base64url')}');\n`,
  { mode: 0o600 }
);
console.log(
  `First sign-in code: ${code.slice(0, 5)}-${code.slice(5)}\nIt is shown only once. Delete the new-copy folder when the copy is running.`
);
