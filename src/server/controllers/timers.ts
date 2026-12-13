import type { Server } from '../context.ts';
import { HEARTBEAT_MS, removeLive } from '../repositories/sandboxes.ts';
import { beat } from '../services/heartbeat.ts';
import { SWEEP_EVERY_MS, sweepIdle } from '../services/sweep.ts';

/** The idle sweep and the heartbeat. One of each per process: a new copy replaces the old copy's timers. */
export function startTimers(s: Server): void {
  const { shared } = s;
  if (shared.sweeper) clearInterval(shared.sweeper);
  shared.sweeper = setInterval(() => sweepIdle(s), SWEEP_EVERY_MS);
  shared.sweeper.unref?.();

  // Other OpenCodes (and this list in the settings) tell live sandboxes from stale ones by this heartbeat.
  if (shared.heartbeat) clearInterval(shared.heartbeat);
  shared.heartbeat = setInterval(() => void beat(s), HEARTBEAT_MS);
  shared.heartbeat.unref?.();
  if (!shared.exitHook) {
    shared.exitHook = true;
    process.on('exit', () => {
      try {
        removeLive(process.pid);
      } catch {}
    });
  }
  void beat(s);
}
