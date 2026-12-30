import { build, transform } from 'esbuild';
import { readFile } from 'node:fs/promises';
const plain = { 'template-literal': false };
const text = {
  name: 'text',
  setup(b) {
    b.onLoad({ filter: /\.(client\.js|css|html)$/ }, async ({ path }) => {
      if (path.endsWith('.js')) {
        const { outputFiles } = await build({
          entryPoints: [path],
          bundle: true,
          write: false,
          format: 'esm',
          minify: true,
          supported: plain
        });
        return { contents: outputFiles[0].text.trim(), loader: 'text' };
      }
      const src = await readFile(path, 'utf8');
      const contents = path.endsWith('.html')
        ? src.replace(/>\n+</g, '><')
        : (await transform(src, { loader: 'css', minify: true })).code;
      return { contents: contents.trim(), loader: 'text' };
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
