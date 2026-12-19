// Guards the "the host provides it" rule:
//  1. every package the source imports is a peerDependency (or a Node/Bun built-in), and
//  2. the GUI bundle only `require`s such packages, so nothing the host provides is compiled into it.
import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { Glob } from 'bun';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
// `@opencode/ui` is a module the desktop app itself provides to plugin folders; it is no npm package.
const peers = new Set([...Object.keys(pkg.peerDependencies ?? {}), '@opencode/ui']);

/** `@opencode/plugin/gui` -> `@opencode/plugin`, `solid-js/web` -> `solid-js` */
const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');
const external = (specifier: string) =>
  !specifier.startsWith('.') && !specifier.startsWith('/') && !isBuiltin(specifier) && !specifier.startsWith('bun:');

const problems: string[] = [];

const sources = [
  'index.ts',
  'tui.tsx',
  ...[...new Glob('src/**/*.{ts,tsx}').scanSync({ cwd: root })].filter((file) => !file.endsWith('.test.ts')),
];
for (const file of sources) {
  const text = readFileSync(`${root}${file}`, 'utf8');
  for (const match of text.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)) {
    const specifier = match[1];
    if (external(specifier) && !peers.has(packageOf(specifier))) {
      problems.push(`${file} imports ${specifier}: add ${packageOf(specifier)} to peerDependencies`);
    }
  }
}

const bundle = `${root}gui/init.js`;
let required: string[] = [];
try {
  required = [...readFileSync(bundle, 'utf8').matchAll(/require\(\s*"([^"]+)"\s*\)/g)].map((match) => match[1]);
} catch {
  problems.push('gui/init.js is missing: run `bun run build` first');
}
for (const specifier of new Set(required)) {
  if (external(specifier) && !peers.has(packageOf(specifier))) {
    problems.push(`the GUI bundle requires ${specifier}, which is not a peerDependency`);
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`dependencies ok: ${sources.length} source files, bundle requires ${[...new Set(required)].join(', ')}`);
