// Empacota a app num único ficheiro dist/SmartSim.html (JS e CSS embutidos).
// Uso: node scripts/build.mjs [--watch]
import { build, context } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'SmartSim.html');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const emit = {
  name: 'single-html',
  setup(b) {
    b.onEnd((result) => {
      if (result.errors.length || !result.outputFiles) return;
      const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
      const css = readFileSync(join(root, 'src/app/style.css'), 'utf8');
      const html = readFileSync(join(root, 'src/app/index.html'), 'utf8')
        .replace('/*CSS*/', () => css)
        .replace('/*JS*/', () => js);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, html);
      console.log(`dist/SmartSim.html — ${(html.length / 1024).toFixed(0)} kB`);
    });
  },
};

const options = {
  entryPoints: [join(root, 'src/app/main.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  write: false,
  loader: { '.json': 'json' },
  legalComments: 'none',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [emit],
};

if (process.argv.includes('--watch')) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('A observar alterações… (Ctrl+C para sair)');
} else {
  await build(options);
}
