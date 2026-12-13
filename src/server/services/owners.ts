import { homedir } from 'node:os';
import { isInside } from '../../utils/paths.ts';
import type { Server } from '../context.ts';

/** A pending shell call and its create.before are matched within this window. */
const SHELL_MATCH_MS = 30_000;

/**
 * create.before only knows the cwd and command. The shell call that started it was recorded by execute.before
 * just before: take the oldest unmatched one around the cwd for the session. The project is always the deepest
 * known project around the cwd, so a wrong or missing session directory can't widen it (e.g. to the home folder).
 */
export function shellOwner({ shared }: Server, cwd: string): { sessionID?: string; directory: string } {
  const now = Date.now();
  const candidates = [...shared.running.values()]
    .filter(
      (call) => !call.matched && now - call.at < SHELL_MATCH_MS && (!call.directory || isInside(cwd, call.directory)),
    )
    .sort((a, b) => a.at - b.at);
  const call = candidates[0];
  if (call) call.matched = true;
  const dirs = new Set([...shared.projects.keys(), ...[...shared.sessions.values()].map((info) => info.directory)]);
  if (call?.directory) dirs.add(call.directory);
  const home = homedir();
  const directory =
    [...dirs]
      .filter((dir) => isInside(cwd, dir) && (dir !== home || cwd === home))
      .sort((a, b) => b.length - a.length)[0] ?? cwd;
  // Not an agent shell call (your own `!` command, a terminal): no session.
  return { sessionID: call?.sessionID, directory };
}

const around = (dir: string | undefined, directory: string) =>
  !!dir && (isInside(dir, directory) || isInside(directory, dir));

/** The session of a project that was used last: the one that gets asked for traffic nobody's call is behind. */
export function projectSession({ shared }: Server, directory: string): string | undefined {
  const used = [...shared.runtimes.values()]
    .filter((entry) => around(entry.directory, directory))
    .sort((a, b) => b.lastUsed - a.lastUsed)[0];
  if (used) return used.sessionID;
  return [...shared.sessions.values()].reverse().find((info) => around(info.directory, directory))?.rootID;
}

/**
 * MCP servers are shared by every session of a project, so a connection is attributed to the session whose tool call
 * is in flight (the latest one). With no call in flight (a server starting up) it is the project's session used last;
 * that one is only asked, the agent isn't stopped when you don't answer. With no session at all, only the lists decide.
 */
export function mcpOwner(s: Server, directory: string): { sessionID: string; quiet: boolean } | undefined {
  const call = [...s.shared.calls.values()]
    .filter((entry) => around(entry.directory, directory))
    .sort((a, b) => b.at - a.at)[0];
  if (call) return { sessionID: call.sessionID, quiet: false };
  const sessionID = projectSession(s, directory);
  return sessionID ? { sessionID, quiet: true } : undefined;
}
