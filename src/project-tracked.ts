import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_MODES, isValidEnvPattern, sanitizePathLists, type PathLists } from "./env.ts";
import { NETWORK_IN, NETWORK_OUT, type ProjectSettings } from "./options.ts";

/**
 * Project-tracked mode: the project's settings and lists live in `.opencode-sandbox/sandbox.settings.json`, so a team
 * can share them in source control. `.opencode-sandbox/homeDir` holds files that are copied into the sandbox home.
 * While the sandbox is on, the whole folder is read-only for the agent (see backend.ts); the plugin and you can write it.
 */

export const SANDBOX_DIR = ".opencode-sandbox";
export const SETTINGS_FILE = "sandbox.settings.json";
export const HOME_DIR = "homeDir";

export const sandboxDirOf = (project: string) => join(project, SANDBOX_DIR);
export const settingsFileOf = (project: string) => join(sandboxDirOf(project), SETTINGS_FILE);
export const homeSourceOf = (project: string) => join(sandboxDirOf(project), HOME_DIR);

/** Settings that are about this machine or this file's location; never read from or written to the shared file. */
const LOCAL_ONLY = new Set(["enabled", "lockConfig", "storage"]);
const BOOLEANS = ["localhost", "projectOnlyWrites", "syntheticHome", "protectHooks", "blockCredentials", "mcpProjectWrite"] as const;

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
export const SHARED_SETTING_KEYS = ["networkOut", "networkIn", "forwardEnvMode", ...BOOLEANS] as const;

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** Only known keys with valid values get through: the file is edited by hand and by teammates. */
function sanitize(raw: any): Partial<ProjectSettings> {
  const out: Record<string, unknown> = {};
  if (NETWORK_OUT.includes(raw?.networkOut)) out.networkOut = raw.networkOut;
  if (NETWORK_IN.includes(raw?.networkIn)) out.networkIn = raw.networkIn;
  if (ENV_MODES.includes(raw?.forwardEnvMode)) out.forwardEnvMode = raw.forwardEnvMode;
  for (const key of BOOLEANS) if (typeof raw?.[key] === "boolean") out[key] = raw[key];
  return out as Partial<ProjectSettings>;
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
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("expected an object");
    return {
      value: {
        settings: sanitize(raw.settings),
        lists: { allow: strings(raw.lists?.allow), deny: strings(raw.lists?.deny) },
        env: { allow: strings(raw.env?.allow).filter(isValidEnvPattern), deny: strings(raw.env?.deny).filter(isValidEnvPattern) },
        path: sanitizePathLists(raw.path),
      },
    };
  } catch (error) {
    return { error: `${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Writes the shared file (atomically) and makes sure `homeDir` exists next to it. */
export function writeShared(project: string, state: { settings: ProjectSettings; lists: Lists; env: Lists; path: PathLists }): void {
  const settings = Object.fromEntries(Object.entries(state.settings).filter(([key]) => !LOCAL_ONLY.has(key)));
  mkdirSync(homeSourceOf(project), { recursive: true });
  const path = settingsFileOf(project);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ settings, lists: state.lists, env: state.env, path: state.path }, null, 2)}\n`);
  renameSync(tmp, path);
}
