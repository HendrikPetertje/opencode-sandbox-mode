import type { Server } from '../context.ts';

export const SWEEP_EVERY_MS = 10 * 60_000;
/** Runtimes without a shell call or network request for this long are released (tabs closed while the TUI was gone). */
const IDLE_RELEASE_MS = 2 * 60 * 60_000;

/** Tabs closed while no TUI was watching (crash, quit) never send `release`; idle runtimes go after a while. */
export function sweepIdle({ shared, runtimes }: Server): void {
  const now = Date.now();
  const busy = new Set([...shared.running.values()].map((call) => call.sessionID));
  for (const entry of shared.runtimes.values()) {
    if (!busy.has(entry.sessionID) && now - entry.lastUsed > IDLE_RELEASE_MS)
      void runtimes.release(entry.sessionID, 'idle');
  }
  for (const [id, call] of shared.running) if (now - call.at > IDLE_RELEASE_MS) shared.running.delete(id);
  for (const [id, call] of shared.calls) if (now - call.at > IDLE_RELEASE_MS) shared.calls.delete(id);
}
