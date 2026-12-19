import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** OpenCode's global config file: opencode.jsonc, else opencode.json, in the config folder. */
export function configFile(): string {
  const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
  const names = ['opencode.jsonc', 'opencode.json'].map((name) => join(dir, name));
  return names.find(existsSync) ?? names[0] ?? join(dir, 'opencode.jsonc');
}
