import { existsSync, mkdirSync } from 'node:fs';
import { json } from '../../utils/json.ts';
import { log, logError } from '../../utils/logs.ts';
import { openFolder } from '../../utils/open-folder.ts';
import { projectHash, stateDir } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { sandboxDirOf } from '../repositories/project-tracked.ts';
import { removeProjectFiles, removeProjectFilesByHash } from '../repositories/state.ts';
import type { FolderInput, SandboxInput, WindowInput } from '../types.ts';
import { beat, sandboxList } from './heartbeat.ts';
import { statePayload } from './state-payload.ts';

/** Wipes the sandbox home, MCP folders and settings of this project (only while its sandbox is off). */
export async function removeFiles(s: Server, input: WindowInput | undefined) {
  const state = s.projects.project(await s.sessions.dirOf(input));
  if (state.settings.enabled) {
    return {
      ...(await statePayload(s, input ?? {})),
      removed: false,
      reason: 'The sandbox is on for this project. Turn it off first.',
    };
  }
  try {
    removeProjectFiles(state.directory);
  } catch (error) {
    logError("removing the project's sandbox files", error);
    return {
      ...(await statePayload(s, input ?? {})),
      removed: false,
      reason: `Couldn't remove them: ${(error as Error)?.message ?? error}`,
    };
  }
  // Forget the cached state too, or the next change would write the old settings and lists back.
  s.shared.projects.delete(state.directory);
  for (const entry of [...s.shared.runtimes.values()]) {
    if (entry.directory === state.directory) await s.runtimes.release(entry.sessionID, 'files removed');
  }
  log('project.files.removed', { directory: state.directory });
  s.emit('changed', {});
  return { ...(await statePayload(s, input ?? {})), removed: true };
}

/** Every sandbox on the machine, for the list view. */
export async function listAllSandboxes(s: Server, input: WindowInput | undefined) {
  await beat(s);
  const directory = await s.sessions.dirOf(input);
  return json({ sandboxes: sandboxList(input, directory) });
}

export async function removeSandbox(s: Server, input: SandboxInput | undefined) {
  const hash = String(input?.hash ?? '');
  const directory = await s.sessions.dirOf(input);
  const fail = (reason: string) => json({ removed: false, reason, sandboxes: sandboxList(input, directory) });
  if (!/^[0-9a-f]{16}$/.test(hash)) return fail('That is not a sandbox.');
  await beat(s);
  const info = sandboxList(input, directory).find((entry) => entry.hash === hash);
  if (!info) return fail('That sandbox no longer exists.');
  if (info.live) {
    return fail(
      info.here
        ? 'The sandbox is on for this project in this OpenCode. Turn it off first.'
        : 'The sandbox is on in another OpenCode. Turn it off there first.',
    );
  }
  try {
    removeProjectFilesByHash(hash);
  } catch (error) {
    logError('removing a sandbox', error);
    return fail(`Couldn't remove it: ${(error as Error)?.message ?? error}`);
  }
  // Cached state would write the old settings back on the next change.
  for (const [key, state] of [...s.shared.projects]) {
    if (projectHash(state.directory) === hash) s.shared.projects.delete(key);
  }
  log('sandbox.removed', { hash, directory: info.directory });
  s.emit('changed', {});
  return json({ removed: true, sandboxes: sandboxList(input, directory) });
}

/** The windows can't spawn processes: they ask the server to. Only these two folders can be opened. */
export async function openKnownFolder(s: Server, input: FolderInput | undefined) {
  try {
    if (input?.which === 'state') {
      mkdirSync(stateDir(), { recursive: true });
      openFolder(stateDir());
      return json({ ok: true });
    }
    if (input?.which === 'tracked') {
      const dir = sandboxDirOf(await s.sessions.dirOf(input));
      if (!existsSync(dir)) return json({ ok: false, reason: 'There is no .opencode-sandbox folder yet.' });
      openFolder(dir);
      return json({ ok: true });
    }
  } catch (error) {
    return json({ ok: false, reason: String((error as Error)?.message ?? error) });
  }
  return json({ ok: false, reason: 'Unknown folder.' });
}
