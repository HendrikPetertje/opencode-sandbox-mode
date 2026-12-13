import { logError } from '../../utils/logs.ts';
import { sleep, withTimeout } from '../../utils/timeout.ts';
import type { Core, SessionID, SessionInfo } from '../types.ts';

const LOOKUP_TIMEOUT_MS = 3_000;
const LOOKUP_ATTEMPTS = 4;
const LOOKUP_RETRY_MS = 250;

/** What we know about OpenCode's sessions: their project directory and root session. */
export function createSessions({ ctx, shared, fallbackDir }: Core) {
  /**
   * A session's project directory and root session (subagents share their root's sandbox). A brand-new session can
   * briefly fail to look up, so this retries; if it still fails, `directory` is the caller's hint or undefined.
   * Never guess this copy's own location: that may be the home folder, which contains every project.
   */
  const info = async (sessionID: string, hint?: string): Promise<{ directory?: string; rootID: string }> => {
    const known = shared.sessions.get(sessionID);
    if (known) return known;
    let failure: unknown;
    for (let attempt = 0; attempt < LOOKUP_ATTEMPTS; attempt++) {
      if (attempt > 0) await sleep(LOOKUP_RETRY_MS * attempt);
      try {
        // The ID is a plain string here: it comes from an event or from a window.
        const got = await withTimeout(ctx.session.get({ sessionID: sessionID as SessionID }), LOOKUP_TIMEOUT_MS);
        const directory: string | undefined = got?.location?.directory ?? hint;
        const rootID = got?.parentID ? (await info(got.parentID, directory)).rootID : sessionID;
        if (!directory) return { rootID };
        const found: SessionInfo = { directory, rootID };
        shared.sessions.set(sessionID, found);
        return found;
      } catch (error) {
        failure = error;
      }
    }
    logError(`session lookup ${sessionID} (${LOOKUP_ATTEMPTS} attempts)`, failure);
    return { directory: hint, rootID: sessionID };
  };

  const dir = async (sessionID: string | undefined, hint?: string) =>
    (sessionID ? (await info(sessionID, hint)).directory : undefined) ?? hint ?? fallbackDir();

  /** The project directory a window's RPC call is about: its session's, else the directory it sent, else this location. */
  const dirOf = async (input: { sessionID?: string; directory?: string } | undefined) =>
    input?.sessionID ? await dir(input.sessionID, input?.directory) : (input?.directory ?? fallbackDir());

  return { info, dir, dirOf };
}
