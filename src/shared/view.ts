import type { SettingRow } from './options.ts';
import type { Payload } from './payload.ts';

/** Which list the list editor shows. */
export type ListView = {
  scope: 'project' | 'global' | 'env' | 'path';
  kind: 'allow' | 'deny' | 'prepend' | 'append' | 'drop';
};

/** Two taps on a row within this window count as a double tap. */
export const DOUBLE_TAP_MS = 600;

/** Colour names per setting value: the windows map them to their own palette. */
export const VALUE_TONE: Record<string, 'gold' | 'iris' | 'foam' | 'muted'> = {
  open: 'gold',
  ask: 'iris',
  closed: 'foam',
  off: 'muted',
  allow: 'foam',
  deny: 'gold',
  local: 'gold',
  project: 'iris',
};

export const listKey = (row: SettingRow['key']): ListView | undefined => {
  const match = /^list:(project|global):(allow|deny)$/.exec(row);
  if (match) return { scope: match[1] as ListView['scope'], kind: match[2] as ListView['kind'] };
  const path = /^list:path:(prepend|append|drop)$/.exec(row);
  return path ? { scope: 'path', kind: path[1] as ListView['kind'] } : undefined;
};

export const listTitle = (view: ListView) =>
  view.scope === 'env'
    ? `Environment ${view.kind === 'allow' ? 'whitelist' : 'blacklist'}`
    : view.scope === 'path'
      ? `PATH ${view.kind}`
      : `${view.scope === 'project' ? 'Project' : 'Global'} ${view.kind === 'allow' ? 'allowlist' : 'blocklist'}`;

/** What the add prompt starts with. */
export const list0 = (view: ListView) => (view.scope === 'project' || view.scope === 'global' ? '^' : '');

export const errorText = (error: unknown) => String((error as Error)?.message ?? error);

/** The entries of the list a view shows (`project`, `global`, `env` allow/deny, or one of the `PATH` lists). */
export function listEntries(lists: Payload['lists'], view: ListView): string[] {
  if (view.scope === 'path') return lists.path[view.kind] ?? [];
  const group = view.scope === 'env' ? lists.env : view.scope === 'global' ? lists.global : lists.project;
  return view.kind === 'allow' || view.kind === 'deny' ? group[view.kind] : [];
}
