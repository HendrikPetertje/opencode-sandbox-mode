// Bundles src/gui/entry.ts into gui/init.js, the one CommonJS file the desktop app loads (it reads only the gui/
// folder, so src/shared has to be compiled in). Everything the host provides stays a `require`.
import { writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const result = await Bun.build({
  entrypoints: [`${root}src/gui/entry.ts`],
  format: 'cjs',
  target: 'browser',
  external: ['@opencode/*'],
  minify: false,
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const text = await result.outputs[0].text();
writeFileSync(`${root}gui/init.js`, text);
console.log(`gui/init.js: ${(text.length / 1024).toFixed(1)} kB`);
