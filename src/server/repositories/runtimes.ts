import { rmSync } from 'node:fs';
import { log } from '../../utils/logs.ts';
import type { Core, Runtime } from '../types.ts';
import type { createProxies } from './proxies.ts';

/** The sandbox runtime of each root session: its proxy and its one-off network answers. */
export function createRuntimes({ shared, emit }: Core, proxies: ReturnType<typeof createProxies>) {
  const runtime = (sessionID: string, directory: string): Runtime => {
    let entry = shared.runtimes.get(sessionID);
    if (!entry) {
      entry = { sessionID, directory, once: new Map(), lastUsed: Date.now() };
      shared.runtimes.set(sessionID, entry);
      log('runtime.start', { sessionID, directory });
    }
    entry.lastUsed = Date.now();
    return entry;
  };

  /** Drops a session's runtime: its pending questions are refused and its proxy is closed. */
  const release = async (sessionID: string, reason: string) => {
    const entry = shared.runtimes.get(sessionID);
    for (const [key, ask] of shared.asks) {
      if (ask.sessionID !== sessionID) continue;
      shared.asks.delete(key);
      ask.resolve(false);
    }
    if (!entry) return;
    shared.runtimes.delete(sessionID);
    log('runtime.release', { sessionID, reason });
    const proxy = await entry.proxy?.catch(() => undefined);
    await proxy?.close();
    if (shared.backend?.linkedNetwork) rmSync(proxies.bridgeDir(entry), { recursive: true, force: true });
    emit('changed', {});
  };

  return { runtime, release };
}
