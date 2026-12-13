import { join } from 'node:path';
import type { PathRules } from '../shared/env.ts';

const trimSlash = (entry: string) => (entry.length > 1 ? entry.replace(/\/+$/, '') : entry);

function pathPattern(pattern: string, realHome: string): RegExp {
  const expanded = pattern === '~' ? realHome : pattern.startsWith('~/') ? join(realHome, pattern.slice(2)) : pattern;
  const source = trimSlash(expanded)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`);
}

/** `PATH` for a sandboxed command: entries matching `drop` removed, `prepend` in front, `append` behind, no duplicates. */
export function filterPath(
  path: string | undefined,
  rules: PathRules,
  homes: { sandbox: string; real: string; project?: string },
): string {
  const drop = rules.drop.map((pattern) => pathPattern(pattern, homes.real));
  const expand = (entry: string) => {
    if (entry === '~') return homes.sandbox;
    if (entry.startsWith('~/')) return join(homes.sandbox, entry.slice(2));
    if (homes.project && (entry === '.' || entry.startsWith('./'))) return join(homes.project, entry);
    return entry;
  };
  const front = rules.prepend.map(expand);
  const back = rules.append.map(expand);
  const kept = (path ?? '')
    .split(':')
    .filter((entry) => entry !== '')
    .map(trimSlash)
    .filter((entry) => !drop.some((pattern) => pattern.test(entry)));
  return [...new Set([...front, ...kept, ...back])].join(':');
}
