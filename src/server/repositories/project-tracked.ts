import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENV_MODES, isValidEnvPattern, type PathLists, sanitizePathLists } from '../../shared/env.ts';
import { NETWORK_IN, NETWORK_OUT, type ProjectSettings } from '../../shared/options.ts';
import { field, isRecord, oneOf, stringList } from '../../shared/values.ts';

/**
 * Project-tracked mode: the project's settings and lists live in `.opencode-sandbox/sandbox.settings.json`, so a team
 * can share them in source control. `.opencode-sandbox/homeDir` holds files that are copied into the sandbox home.
 * While the sandbox is on, the whole folder is read-only for the agent (see backend.ts); the plugin and you can write it.
 */

export const SANDBOX_DIR = '.opencode-sandbox';
export const SETTINGS_FILE = 'sandbox.settings.json';
export const HOME_DIR = 'homeDir';

export const sandboxDirOf = (project: string) => join(project, SANDBOX_DIR);
export const settingsFileOf = (project: string) => join(sandboxDirOf(project), SETTINGS_FILE);
export const homeSourceOf = (project: string) => join(sandboxDirOf(project), HOME_DIR);

/** Settings that are about this machine or this file's location; never read from or written to the shared file. */
const LOCAL_ONLY = new Set(['enabled', 'lockConfig', 'storage']);
const BOOLEANS = [
  'localhost',
  'projectOnlyWrites',
  'syntheticHome',
  'protectHooks',
  'blockCredentials',
  'mcpProjectWrite',
] as const;

interface Lists {
  allow: string[];
  deny: string[];
}

export interface SharedFile {
  settings: Partial<ProjectSettings>;
  lists: Lists;
  env: Lists;
  path: PathLists;
}

/** Settings that belong to the shared file; the rest (`enabled`, `lockConfig`, `storage`) is local. */
export const SHARED_SETTING_KEYS = ['networkOut', 'networkIn', 'forwardEnvMode', ...BOOLEANS] as const;

/** Only known keys with valid values get through: the file is edited by hand and by teammates. */
function sanitize(raw: unknown): Partial<ProjectSettings> {
  const out: Partial<ProjectSettings> = {};
  const networkOut = field(raw, 'networkOut');
  if (oneOf(NETWORK_OUT, networkOut)) out.networkOut = networkOut;
  const networkIn = field(raw, 'networkIn');
  if (oneOf(NETWORK_IN, networkIn)) out.networkIn = networkIn;
  const forwardEnvMode = field(raw, 'forwardEnvMode');
  if (oneOf(ENV_MODES, forwardEnvMode)) out.forwardEnvMode = forwardEnvMode;
  for (const key of BOOLEANS) {
    const value = field(raw, key);
    if (typeof value === 'boolean') out[key] = value;
  }
  return out;
}

export const sharedMtime = (project: string): number | undefined => {
  try {
    return statSync(settingsFileOf(project)).mtimeMs;
  } catch {
    return undefined;
  }
};

/** The shared file, or why it can't be used (a missing file is not an error: `value` and `error` are both unset). */
export function readShared(project: string): { value?: SharedFile; error?: string } {
  const path = settingsFileOf(project);
  if (!existsSync(path)) return {};
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(raw)) throw new Error('expected an object');
    const lists = field(raw, 'lists');
    const env = field(raw, 'env');
    return {
      value: {
        settings: sanitize(raw.settings),
        lists: { allow: stringList(field(lists, 'allow')), deny: stringList(field(lists, 'deny')) },
        env: {
          allow: stringList(field(env, 'allow')).filter(isValidEnvPattern),
          deny: stringList(field(env, 'deny')).filter(isValidEnvPattern),
        },
        path: sanitizePathLists(raw.path),
      },
    };
  } catch (error) {
    return { error: `${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Writes the shared file (atomically) and makes sure `homeDir` exists next to it. */
export function writeShared(
  project: string,
  state: { settings: ProjectSettings; lists: Lists; env: Lists; path: PathLists },
): void {
  const settings = Object.fromEntries(Object.entries(state.settings).filter(([key]) => !LOCAL_ONLY.has(key)));
  mkdirSync(homeSourceOf(project), { recursive: true });
  const path = settingsFileOf(project);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(
    tmp,
    `${JSON.stringify({ settings, lists: state.lists, env: state.env, path: state.path }, null, 2)}\n`,
  );
  renameSync(tmp, path);
}
