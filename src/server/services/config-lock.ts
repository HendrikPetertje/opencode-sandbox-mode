import { resolve } from 'node:path';
import { log, logError } from '../../utils/logs.ts';
import { expandHome, isInside, real } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { SANDBOX_DIR, sandboxDirOf } from '../repositories/project-tracked.ts';
import type { PermissionEvent } from '../types.ts';

/** Permission actions of OpenCode's file-changing tools. */
const FILE_WRITE_ACTIONS = new Set(['edit', 'write', 'patch', 'apply_patch', 'multiedit']);

/** OpenCode's file tools run outside the sandbox, so the config lock has to refuse them here. */
export async function checkConfigLock(s: Server, event: PermissionEvent): Promise<void> {
  if (!FILE_WRITE_ACTIONS.has(event.action) || event.effect === 'deny') return;
  try {
    const { directory } = await s.sessions.info(event.sessionID);
    const paths = directory ? s.projects.locked(directory) : [];
    // The project's .opencode-sandbox folder is read-only whenever the sandbox is on, whatever the config lock says.
    const trackedDir =
      directory && s.projects.project(directory).settings.enabled ? real(sandboxDirOf(directory)) : undefined;
    if (!directory || (paths.length === 0 && !trackedDir)) return;
    const candidates = [
      ...(event.resources ?? []),
      ...Object.values(event.metadata ?? {}).filter((value) => typeof value === 'string'),
    ];
    let tracked = false;
    const hit = candidates.find((candidate: string) => {
      if (typeof candidate !== 'string' || candidate === '*') return false;
      const path = real(candidate.startsWith('~') ? expandHome(candidate) : resolve(directory, candidate));
      if (trackedDir && isInside(path, trackedDir)) return (tracked = true);
      return paths.some((locked) => isInside(path, locked));
    });
    if (!hit) return;
    event.effect = 'deny';
    event.message = tracked
      ? `sandbox-mode: ${hit} is in ${SANDBOX_DIR}, which is read-only while the sandbox is on (turn the sandbox off to change it)`
      : `sandbox-mode: ${hit} is part of the OpenCode config, which the sandbox keeps read-only (turn off "Lock opencode config edits" in the sandbox settings to allow it)`;
    log('lock.deny', { sessionID: event.sessionID, action: event.action, path: hit });
  } catch (error) {
    logError('config lock check', error);
  }
}
