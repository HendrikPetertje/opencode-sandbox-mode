import { field } from '../../shared/values.ts';
import { logError } from '../../utils/logs.ts';
import { sleep } from '../../utils/timeout.ts';
import type { Server } from '../context.ts';
import type { ToolAfter, ToolBefore } from '../types.ts';
import { probe } from './probe.ts';

/**
 * Records the calls in flight (shell calls and other tools, so network traffic can be attributed to a session) and,
 * on the first call of a session with the sandbox on, checks that the sandbox can start.
 */
export async function beforeExecute(s: Server, event: ToolBefore): Promise<void> {
  const { shared, options, projects, sessions, emit } = s;
  try {
    const { directory, rootID } = await sessions.info(event.sessionID);
    if (event.tool === 'shell') {
      const input = field(event.input, 'command');
      const command = typeof input === 'string' ? input : undefined;
      shared.running.set(String(event.id), { sessionID: rootID, directory, command, at: Date.now(), matched: false });
    }
    if (event.tool !== 'shell' && directory) {
      shared.calls.set(String(event.id), { sessionID: rootID, directory, at: Date.now() });
    }
    if (!directory || shared.checked.has(rootID) || !projects.project(directory).settings.enabled) return;
    shared.checked.add(rootID);
    // Every new session checks again, so a fixed machine picks the sandbox back up.
    const problem = probe(s);
    if (!problem) return;
    shared.failed.add(rootID);
    emit('failed', { sessionID: rootID, directory, reason: problem, delaySeconds: options.failDelaySeconds });
    emit('changed', {});
    // Time to press escape before anything runs without the sandbox.
    await sleep(options.failDelaySeconds * 1000);
  } catch (error) {
    logError('execute.before', error);
  }
}

export function afterExecute({ shared }: Server, event: ToolAfter): void {
  shared.running.delete(String(event.id));
  shared.calls.delete(String(event.id));
}
