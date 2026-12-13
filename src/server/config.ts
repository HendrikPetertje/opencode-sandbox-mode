import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Options, parseOptions } from '../shared/options.ts';
import { configDir, expandHome } from '../utils/paths.ts';

/** Strips comments and trailing commas, so a `.jsonc` file can go through JSON.parse. Strings are left alone. */
export function stripJsonc(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      out += text.slice(i, end + 1);
      i = end;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[\]}])/g, '$1');
}

/**
 * Options from opencode.jsonc, extended by the file named in `extends` (jsonc). Keys in that file win over the
 * inline ones. A missing file is fine (it's meant to be git-ignored); an unreadable one is reported in `warning`.
 */
export function resolveOptions(raw: Record<string, unknown> | undefined): { options: Options; warning?: string } {
  const inline = raw ?? {};
  const source = typeof inline.extends === 'string' ? inline.extends.trim() : '';
  if (!source) return { options: parseOptions(inline) };
  const path = source.startsWith('~') ? expandHome(source) : resolve(configDir(), source);
  if (!existsSync(path)) return { options: parseOptions(inline) };
  try {
    const extra = JSON.parse(stripJsonc(readFileSync(path, 'utf8')));
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('expected an object');
    const { extends: _ignored, ...rest } = extra as Record<string, unknown>;
    return { options: parseOptions({ ...inline, ...rest }) };
  } catch (error) {
    return {
      options: parseOptions(inline),
      warning: `${path}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
