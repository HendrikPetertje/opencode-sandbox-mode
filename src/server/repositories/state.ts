import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidEnvPattern, type PathLists, sanitizePathLists } from '../../shared/env.ts';
import type { Options, ProjectSettings, Storage } from '../../shared/options.ts';
import type { Lists } from '../../shared/payload.ts';
import { field, isRecord, stringList } from '../../shared/values.ts';
import { projectHash, stateDir } from '../../utils/paths.ts';
import { readShared, type SharedFile, sharedMtime, writeShared } from './project-tracked.ts';

export interface ProjectState {
  directory: string;
  settings: ProjectSettings;
  /** Allow and block lists of hosts (regexes on host:port). */
  lists: Lists;
  /** Whitelist and blacklist of environment variable names; the "forward ENV variables" mode picks one. */
  env: Lists;
  /** This project's own `PATH` lists (entries limited, see isValidPathEntry), added to the global options. */
  path: PathLists;
  /** Project-tracked mode: the modification time of the shared file as last read or written by this process. */
  sharedMtime?: number;
  /** Project-tracked mode: why the shared file couldn't be used (the last good settings stay in force). */
  sharedError?: string;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

export const projectFile = (directory: string) => projectFileOf(projectHash(directory));
export const globalFile = () => join(stateDir(), 'global.json');
export const projectFileOf = (hash: string) => join(stateDir(), 'projects', `${hash}.json`);
export const homeDirOf = (hash: string) => join(stateDir(), 'homes', hash);
/** What was last copied from `.opencode-sandbox/homeDir` into a project's sandbox home (see home-sync.ts). Not inside the home. */
export const syncManifestOf = (hash: string) => join(stateDir(), 'homes', `${hash}.sync.json`);
/** The sandbox HOME of a project. */
export const homeDir = (directory: string) => homeDirOf(projectHash(directory));

/** The folders of sandboxed MCP servers for one project: `mcp/<server>/<hash>`. */
export function mcpDirsOf(hash: string): string[] {
  try {
    return readdirSync(join(stateDir(), 'mcp'))
      .map((name) => join(stateDir(), 'mcp', name, hash))
      .filter((path) => existsSync(path));
  } catch {
    return [];
  }
}

/** Whether the sandbox left anything on disk for this project. */
export const hasProjectFiles = (directory: string) => {
  const hash = projectHash(directory);
  return existsSync(homeDirOf(hash)) || existsSync(projectFileOf(hash)) || mcpDirsOf(hash).length > 0;
};

/**
 * Deletes what the sandbox made for one project: its home folder, the folders of its MCP servers, and its saved
 * settings and lists. Symlinks in the homes (`homeLinks`) are removed, never followed, so their targets stay.
 */
export function removeProjectFiles(directory: string): void {
  removeProjectFilesByHash(projectHash(directory));
}

/** Same, for a project known only by its hash (its folder may be gone). */
export function removeProjectFilesByHash(hash: string): void {
  rmSync(homeDirOf(hash), { recursive: true, force: true });
  rmSync(syncManifestOf(hash), { force: true });
  for (const path of mcpDirsOf(hash)) rmSync(path, { recursive: true, force: true });
  rmSync(projectFileOf(hash), { force: true });
}

/**
 * Project files are created from the plugin options the first time a project
 * is seen; after that only the UI changes them. In project-tracked mode the
 * settings and lists come from the shared file in the project.
 */
export function loadProject(directory: string, options: Options): ProjectState {
  const stored = readJson(projectFile(directory));
  const lists = field(stored, 'lists');
  const state: ProjectState = {
    directory,
    settings: { ...options.defaults, ...storedSettings(stored), lockConfig: true },
    lists: { allow: stringList(field(lists, 'allow')), deny: stringList(field(lists, 'deny')) },
    env: envLists(field(stored, 'env')),
    path: sanitizePathLists(field(stored, 'path')),
  };
  if (state.settings.storage === 'project') refreshShared(state, true);
  return state;
}

const envLists = (raw: unknown): Lists => ({
  allow: stringList(field(raw, 'allow')).filter(isValidEnvPattern),
  deny: stringList(field(raw, 'deny')).filter(isValidEnvPattern),
});

/** The settings in the project's local file, as they are: they were written by this plugin. */
const storedSettings = (stored: unknown): Partial<ProjectSettings> => {
  const settings = field(stored, 'settings');
  return isRecord(settings) ? (settings as Partial<ProjectSettings>) : {};
};

/** Takes the shared file's settings and lists over, keeping what is local (on/off, location, config lock). */
function overlay(state: ProjectState, shared: SharedFile): void {
  const { enabled, storage, lockConfig } = state.settings;
  state.settings = { ...state.settings, ...shared.settings, enabled, storage, lockConfig };
  state.lists = shared.lists;
  state.env = shared.env;
  state.path = shared.path;
}

/**
 * Project-tracked mode: reads the shared file again when it changed on disk (a pull, an edit by hand).
 * Returns whether the state changed. A broken file keeps the last good settings and sets `sharedError`.
 */
export function refreshShared(state: ProjectState, force = false): boolean {
  if (state.settings.storage !== 'project') return false;
  const mtime = sharedMtime(state.directory);
  if (!force && mtime === state.sharedMtime) return false;
  state.sharedMtime = mtime;
  const { value, error } = readShared(state.directory);
  state.sharedError = error;
  if (!value) return false;
  overlay(state, value);
  return true;
}

/** `lockConfig` is left out on purpose: it has to be switched off by hand after every start and every sandbox on. */
export const saveLocal = (state: ProjectState) => {
  const { lockConfig: _lock, ...settings } = state.settings;
  const { sharedMtime: _mtime, sharedError: _error, ...rest } = state;
  writeJson(projectFile(state.directory), { ...rest, settings });
};

/** Local file always (a copy when the project holds the settings), and the shared file in project-tracked mode. */
export const saveProject = (state: ProjectState) => {
  saveLocal(state);
  if (state.settings.storage === 'project') {
    writeShared(state.directory, state);
    state.sharedMtime = sharedMtime(state.directory);
  }
};

/**
 * Moves the settings between the state folder and the project. To the project: the shared file is made from the
 * current settings when it doesn't exist yet; an existing one (a teammate's) is used as it is. Back to local: the
 * current settings stay as they are.
 */
export function setStorage(state: ProjectState, storage: Storage): { created: boolean } {
  state.settings = { ...state.settings, storage };
  if (storage === 'local') {
    saveLocal(state);
    return { created: false };
  }
  const exists = sharedMtime(state.directory) !== undefined;
  if (exists) {
    refreshShared(state, true);
    saveLocal(state);
  } else {
    saveProject(state);
  }
  return { created: !exists };
}

export function loadGlobal(): Lists {
  const stored = readJson(globalFile());
  return { allow: stringList(field(stored, 'allow')), deny: stringList(field(stored, 'deny')) };
}

export const saveGlobal = (lists: Lists) => writeJson(globalFile(), lists);
