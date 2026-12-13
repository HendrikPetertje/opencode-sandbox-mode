import { logError } from '../../utils/logs.ts';
import type { Server } from '../context.ts';
import type { PermissionEvent } from '../types.ts';
import { decide } from './network.ts';

/** webfetch runs in OpenCode itself, outside the sandbox: send its host through the same lists and popup. */
export async function checkWebfetch(s: Server, event: PermissionEvent): Promise<void> {
  if (event.action !== 'webfetch' || event.effect === 'deny') return;
  try {
    const { directory, rootID } = await s.sessions.info(event.sessionID);
    if (!directory) {
      // Unknown project: if any project has the sandbox on, let the user decide rather than guess.
      if ([...s.shared.projects.values()].some((state) => state.settings.enabled)) {
        event.effect = 'ask';
        event.message = "sandbox-mode: couldn't tell which project this session belongs to, so you decide";
      }
      return;
    }
    if (!s.projects.project(directory).settings.enabled) return;
    const raw = [...(event.resources ?? [])].find((resource: string) => /^https?:\/\//i.test(resource));
    if (!raw) return;
    const url = new URL(raw);
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    const target = `${url.hostname.replace(/^\[|\]$/g, '')}:${port}`;
    s.runtimes.runtime(rootID, directory);
    if (await decide(s, rootID, target, `webfetch ${raw}`)) return;
    event.effect = 'deny';
    event.message = `sandbox-mode: ${target} is not allowed in this project's sandbox`;
  } catch (error) {
    logError('webfetch check', error);
  }
}
