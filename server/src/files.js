// The pages, and everything they need. Nothing comes from another site.
import { HEADERS } from './http.js';
import icon180 from './files/180.png';
import icon192 from './files/192.png';
import icon512 from './files/512.png';
import font from './files/figtree.woff2';
import fontLicense from './files/figtree-license.txt';
import appJs from './pages/app.client.js';
import app from './pages/app.html';
import contactJs from './pages/contact.client.js';
import contact from './pages/contact.html';
import css from './pages/style.css';
import sw from './pages/sw.client.js';

const MANIFEST = JSON.stringify({
  name: 'If I Go Quiet private test',
  short_name: 'If I Go Quiet',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#CDE8E4',
  theme_color: '#CDE8E4',
  icons: [192, 512].map(n => ({ src: `/icons/${n}.png`, sizes: `${n}x${n}`, type: 'image/png' }))
});
const text = (body, type) => ({ body, type: `${type}; charset=utf-8` }),
  // These never change, so phones keep them for a week.
  kept = (body, type) => ({ body, type, cache: 'public, max-age=604800' });
const FILES = {
  '/': text(app, 'text/html'),
  '/join': text(app, 'text/html'),
  '/c': text(contact, 'text/html'),
  '/style.css': text(css, 'text/css'),
  '/app.js': text(appJs, 'text/javascript'),
  '/contact.js': text(contactJs, 'text/javascript'),
  '/sw.js': text(sw, 'text/javascript'),
  '/manifest.webmanifest': text(MANIFEST, 'application/manifest+json'),
  '/icons/180.png': kept(icon180, 'image/png'),
  '/icons/192.png': kept(icon192, 'image/png'),
  '/icons/512.png': kept(icon512, 'image/png'),
  '/fonts/figtree.woff2': kept(font, 'font/woff2'),
  '/fonts/license.txt': kept(fontLicense, 'text/plain; charset=utf-8')
};
export function file(req, path) {
  const f = req.method === 'GET' && Object.hasOwn(FILES, path) && FILES[path];
  if (!f) return new Response('Not found', { status: 404, headers: HEADERS });
  return new Response(f.body, {
    headers: { ...HEADERS, 'content-type': f.type, ...(f.cache ? { 'cache-control': f.cache } : {}) }
  });
}
