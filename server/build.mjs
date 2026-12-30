import { build, transform } from 'esbuild';
import { readFile } from 'node:fs/promises';
const plain = { 'template-literal': false };
const text = {
  name: 'text',
  setup(b) {
    b.onLoad({ filter: /\.(client\.js|css|html)$/ }, async ({ path }) => {
      const src = await readFile(path, 'utf8'),
        loader = path.endsWith('.css') ? 'css' : 'js';
      return {
        contents: path.endsWith('.html')
          ? src.replace(/>\n+</g, '><').trim()
          : (await transform(src, { loader, minify: true, supported: plain })).code.trim(),
        loader: 'text'
      };
    });
  }
};
await build({
  entryPoints: ['src/worker.js'],
  outfile: 'dist/worker.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  supported: plain,
  loader: { '.png': 'binary', '.woff2': 'binary', '.txt': 'text' },
  plugins: [text]
});
