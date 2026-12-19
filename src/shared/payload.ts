import type { ProjectSettings, SettingRow } from './options.ts';
import { field, isRecord } from './values.ts';

/** Allow and block entries (regexes on `host:port`), or an environment whitelist and blacklist. */
export interface Lists {
  allow: string[];
  deny: string[];
}

/** A network question waiting for an answer, as the windows see it. */
export interface AskInfo {
  id: string;
  sessionID?: string;
  directory: string;
  target: string;
  command?: string;
  deadline: number;
  /** Nothing of the agent is known to be behind the connection: a timeout refuses it but doesn't stop the agent. */
  quiet?: boolean;
}

/** One sandbox on this machine, for the "all sandboxes" view. */
export interface SandboxInfo {
  hash: string;
  /** Unknown when only a home folder is left (its settings file is gone). */
  directory: string | null;
  /** Whether the project folder still exists. */
  exists: boolean;
  /** The saved on/off flag. It can be stale: it says nothing about OpenCode running. */
  enabled: boolean;
  /** Live in this OpenCode. */
  here: boolean;
  /** Live in another running OpenCode. */
  elsewhere: boolean;
  /** here or elsewhere: it can't be wiped. */
  live: boolean;
  /** The project of the window asking. */
  current: boolean;
  allow: number;
  deny: number;
  hasHome: boolean;
}

/** What the `state` RPC returns: everything a window shows, because it can't read the server's state itself. */
export interface Payload {
  directory: string;
  rootID: string | null;
  enabled: boolean;
  settings: ProjectSettings;
  rows: SettingRow[];
  lists: {
    project: Lists;
    global: Lists;
    config: Lists;
    env: Lists;
    envConfig: string[];
    path: Record<string, string[]>;
    pathConfig: Record<string, string[]>;
  };
  /** The project's `.opencode-sandbox` folder (project-tracked settings and homeDir). */
  tracked?: { dir: string; exists: boolean; error: string | null };
  keybind?: string;
  failed: boolean;
  problem: string | null;
  backend: string | null;
  askSupported: boolean;
  linkedNetwork: boolean;
  asks?: AskInfo[];
  /** The sandbox home of this project and whether the sandbox left any files for it. */
  files?: { home: string; exists: boolean };
  sandboxCount?: number;
  /** The user's home folder, so a window can show paths with `~`. */
  home?: string;
  /** The state folder, and the same with the home folder as `~`. */
  stateDir?: string;
  stateDirLabel?: string;
  /** The `oc-sandbox` command names and guide text, from the server. */
  command?: { name: string; prefix: string; placeholder: string; guide: string };
}

/** The answers to a network question: once (`allow`, `reject`) or for good (`whitelist`, `blacklist`). */
export type Choice = 'allow' | 'whitelist' | 'reject' | 'blacklist';
export const CHOICES: Choice[] = ['allow', 'whitelist', 'reject', 'blacklist'];

/** A `state` reply: the server always sends settings with it, which is all the windows check. */
export const isPayload = (value: unknown): value is Payload => isRecord(value) && isRecord(value.settings);

export const isAskInfo = (value: unknown): value is AskInfo =>
  isRecord(value) && typeof value.id === 'string' && typeof value.target === 'string';

/** The reply of `sandboxes`, `removeSandbox` and `removeFiles`. */
export interface SandboxReply {
  sandboxes?: SandboxInfo[];
  removed: boolean;
  reason?: string;
}

export function sandboxReply(reply: unknown): SandboxReply {
  const sandboxes = field(reply, 'sandboxes');
  const reason = field(reply, 'reason');
  return {
    sandboxes: Array.isArray(sandboxes) ? sandboxes : undefined,
    removed: field(reply, 'removed') === true,
    reason: typeof reason === 'string' ? reason : undefined,
  };
}
