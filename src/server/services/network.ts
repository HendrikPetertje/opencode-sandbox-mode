import { ASK_LABEL } from '../../oc-sandbox-shell-exec/config.ts';
import { judge } from '../../shared/patterns.ts';
import { log, logError } from '../../utils/logs.ts';
import { projectHash } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import type { Ask } from '../types.ts';
import { askPayload } from './asks.ts';
import { mcpOwner, projectSession } from './owners.ts';

/** Whether the root session `sessionID` may connect to `target` (`host:port`). */
export async function decide(
  s: Server,
  sessionID: string,
  target: string,
  command?: string,
  quiet = false,
): Promise<boolean> {
  const { shared, projects, sessions, runtimes, config, emit, latest } = s;
  const entry = shared.runtimes.get(sessionID);
  const directory = entry?.directory ?? (await sessions.dir(sessionID));
  const { settings } = projects.project(directory);
  if (!settings.enabled || settings.networkOut === 'open') return true;
  if (settings.networkOut === 'closed') return false;
  const verdict = judge(target, projects.allLists(directory));
  if (verdict !== 'ask') return verdict === 'allow';
  const own = runtimes.runtime(sessionID, directory);
  const remembered = own.once.get(target);
  if (remembered !== undefined) return remembered;

  const key = `${sessionID}\u0000${target}`;
  const existing = shared.asks.get(key);
  if (existing && !existing.settled) return existing.promise;
  if (existing) shared.asks.delete(key);

  let resolve!: (allowed: boolean) => void;
  const promise = new Promise<boolean>((done) => (resolve = done));
  const running = [...shared.running.values()].filter((call) => call.sessionID === sessionID).at(-1);
  const timeout = config().askTimeoutSeconds * 1000;
  const ask: Ask = {
    id: `${projectHash(directory)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sessionID,
    directory,
    target,
    command: command ?? running?.command,
    deadline: Date.now() + timeout,
    quiet,
    settled: false,
    resolve: (allowed) => {
      if (ask.settled) return;
      ask.settled = true;
      resolve(allowed);
    },
    promise,
  };
  shared.asks.set(key, ask);
  log('ask', { id: ask.id, sessionID, target, command: ask.command });
  emit('ask', askPayload(ask));
  setTimeout(() => {
    if (ask.settled) return;
    // The connection is refused and the agent stops. The ask is dropped, so the next connection asks again.
    ask.resolve(false);
    if (shared.asks.get(key) === ask) shared.asks.delete(key);
    log('timeout', { id: ask.id, sessionID, target, quiet });
    emit('changed', {});
    // No call of the agent is known to be behind this connection: refuse it but leave the agent running.
    if (quiet) return;
    void latest()
      ?.interrupt(sessionID)
      .catch((error) => logError(`interrupt ${sessionID}`, error));
    emit('halted', { sessionID, directory, target });
  }, timeout);
  return promise;
}

/** The MCP servers of a project: asked as the session whose tool call is in flight. */
export async function decideMcp(s: Server, directory: string, target: string): Promise<boolean> {
  const owner = mcpOwner(s, directory);
  if (!owner) {
    const state = s.projects.project(directory);
    const allowed = state.settings.networkOut === 'open' || judge(target, s.projects.allLists(directory)) === 'allow';
    log('mcp.network', { target, directory, allowed, reason: 'no session to ask' });
    return allowed;
  }
  const allowed = await decide(s, owner.sessionID, target, 'MCP server', owner.quiet);
  log('mcp.network', { target, directory, allowed, sessionID: owner.sessionID, quiet: owner.quiet });
  return allowed;
}

/**
 * Commands you start yourself with `oc-sandbox` have no session either: the popup goes to the project's session
 * used last, and it is never the agent that is stopped when you don't answer. With no session at all, only the lists decide.
 */
export async function decideExternal(s: Server, directory: string, target: string): Promise<boolean> {
  const sessionID = projectSession(s, directory);
  if (!sessionID) {
    const allowed =
      s.projects.project(directory).settings.networkOut === 'open' ||
      judge(target, s.projects.allLists(directory)) === 'allow';
    log('external.network', { target, directory, allowed, reason: 'no session to ask' });
    return allowed;
  }
  const allowed = await decide(s, sessionID, target, ASK_LABEL, true);
  log('external.network', { target, directory, allowed, sessionID });
  return allowed;
}
