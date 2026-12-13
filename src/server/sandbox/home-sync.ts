import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { projectHash } from '../../utils/paths.ts';
import { homeSourceOf } from '../repositories/project-tracked.ts';
import { syncManifestOf } from '../repositories/state.ts';

/**
 * Copies the files of a project's `.opencode-sandbox/homeDir` into its sandbox home, one way: nothing in the home goes
 * back. A file is copied when the home doesn't have it yet or when the source changed since it was last copied, so
 * tools can change their own copy in between. The plugin runs this outside the sandbox, so it never follows a symlink:
 * not in the source (a symlink there could point at a credential file), and not in the home (a link from `homeLinks`
 * would send the copy to the real file behind it). A file at such a link's place replaces the link.
 */

type Manifest = Record<string, string>;

const lstat = (path: string) => {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
};

function readManifest(path: string): Manifest {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

export interface SyncResult {
  copied: string[];
  skipped: string[];
}

export function syncHomeDir(source: string, home: string, manifestPath: string): SyncResult {
  const result: SyncResult = { copied: [], skipped: [] };
  mkdirSync(source, { recursive: true });
  mkdirSync(home, { recursive: true });
  const manifest = readManifest(manifestPath);
  let changed = false;

  const copy = (rel: string, from: string, signature: string) => {
    const to = join(home, rel);
    let current = home;
    for (const part of relative(home, dirname(to)).split(sep).filter(Boolean)) {
      current = join(current, part);
      const entry = lstat(current);
      if (!entry) mkdirSync(current);
      else if (!entry.isDirectory()) return void result.skipped.push(rel);
    }
    const existing = lstat(to);
    if (existing?.isDirectory()) return void result.skipped.push(rel);
    if (manifest[rel] === signature && existing?.isFile()) return;
    if (existing) unlinkSync(to);
    copyFileSync(from, to);
    manifest[rel] = signature;
    changed = true;
    result.copied.push(rel);
  };

  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const entry = lstat(path);
      const next = rel ? join(rel, name) : name;
      if (!entry || entry.isSymbolicLink()) {
        result.skipped.push(next);
      } else if (entry.isDirectory()) {
        walk(path, next);
      } else if (entry.isFile()) {
        copy(next, path, `${entry.size}:${entry.mtimeMs}`);
      }
    }
  };
  walk(source, '');

  if (changed) {
    mkdirSync(dirname(manifestPath), { recursive: true });
    const tmp = `${manifestPath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(manifest));
    renameSync(tmp, manifestPath);
  }
  return result;
}

/** The project's `.opencode-sandbox/homeDir` into its sandbox home. */
export const syncProjectHome = (directory: string, home: string): SyncResult =>
  syncHomeDir(homeSourceOf(directory), home, syncManifestOf(projectHash(directory)));
