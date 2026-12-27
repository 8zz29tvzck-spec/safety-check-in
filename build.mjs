// Turns src/template.html and src/logic.js into the static site in docs/.
import { parseDocument } from 'htmlparser2';
import { build } from 'esbuild';
import fs from 'node:fs';

const NAMES = { tabindex: 'tabIndex', for: 'htmlFor', class: 'className', autocomplete: 'autoComplete', inputmode: 'inputMode', maxlength: 'maxLength', datetime: 'dateTime' };
const svgName = n => (/^(aria|data)-/.test(n) ? n : n.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));

// "{{a.b}}" becomes a lookup. Loop variables are locals; everything else is on v.
const lookup = (path, locals) => {
  if (path === 'true' || path === 'false') return path;
  const [head, ...rest] = path.split('.');
  return (locals.includes(head) ? head : 'v.' + head) + rest.map(k => (/^\d/.test(k) ? `?.[${k}]` : '?.' + k)).join('');
};
const expr = (text, locals) => {
  const whole = text.match(/^\s*\{\{\s*([\w.$]+)\s*\}\}\s*$/);
  if (whole) return lookup(whole[1], locals);
  const parts = text.split(/\{\{\s*([\w.$]+)\s*\}\}/);
  return parts.map((p, i) => (i % 2 ? `(${lookup(p, locals)} ?? '')` : JSON.stringify(p))).filter(p => p !== '""').join(' + ') || '""';
};
// A later declaration replaces an earlier one, as in CSS.
const style = (text, locals) => '{' + [...new Map(text.split(';').filter(d => d.trim()).map(d => {
  const at = d.indexOf(':');
  if (at < 0) throw new Error('Cannot read style: ' + d);
  return [JSON.stringify(svgName(d.slice(0, at).trim())), expr(d.slice(at + 1).trim(), locals)];
}))].map(([k, val]) => k + ': ' + val).join(', ') + '}';

function node(n, locals) {
  if (n.type === 'text') return /^\s*\n\s*$/.test(n.data) || !n.data ? null : /\{\{/.test(n.data) ? expr(n.data, locals) : JSON.stringify(n.data);
  if (n.type === 'comment') return null;
  const kids = more => n.children.map(c => node(c, more)).filter(Boolean);
  if (n.name === 'sc-if') return `(${expr(n.attribs.value, locals)}) ? h(F, null, ${kids(locals).join(', ')}) : null`;
  if (n.name === 'sc-for') {
    const as = n.attribs.as;
    return `(${expr(n.attribs.list, locals)} || []).map((${as}, i) => h(F, { key: i }, ${kids([...locals, as]).join(', ')}))`;
  }
  const props = Object.entries(n.attribs).map(([k, val]) => JSON.stringify(NAMES[k] || svgName(k)) + ': ' + (k === 'style' ? style(val, locals) : expr(val, locals)));
  return `h(${[JSON.stringify(n.name), `{${props.join(', ')}}`, ...kids(locals)].join(', ')})`;
}

const tree = parseDocument(fs.readFileSync('src/template.html', 'utf8'), { lowerCaseAttributeNames: false, lowerCaseTags: false, recognizeSelfClosing: true });
const body = tree.children.map(c => node(c, [])).filter(Boolean).join(', ');
const entry = `import { createElement as h, Fragment as F } from 'react';
import { createRoot } from 'react-dom/client';
import Logic from './src/logic.js';
class App extends Logic { render() { const v = this.renderVals(); return h(F, null, ${body}); } }
createRoot(document.getElementById('app')).render(h(App));`;

fs.rmSync('docs', { recursive: true, force: true });
fs.mkdirSync('docs/fonts', { recursive: true });
await build({ stdin: { contents: entry, resolveDir: '.' }, bundle: true, minify: true, format: 'iife', target: 'es2020', define: { 'process.env.NODE_ENV': '"production"' }, outfile: 'docs/app.js' });
const font = 'node_modules/@fontsource-variable/figtree/';
fs.copyFileSync(font + 'files/figtree-latin-wght-normal.woff2', 'docs/fonts/figtree.woff2');
fs.copyFileSync(font + 'LICENSE', 'docs/fonts/LICENSE.txt');
fs.writeFileSync('docs/style.css', `@font-face{font-family:Figtree;src:url(fonts/figtree.woff2) format("woff2");font-weight:300 900;font-display:swap}\n` + fs.readFileSync('src/base.css', 'utf8'));
fs.copyFileSync('src/index.html', 'docs/index.html');
fs.writeFileSync('docs/.nojekyll', '');
console.log('Built docs/');
