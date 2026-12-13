import { logError } from '../../utils/logs.ts';
import type { Server } from '../context.ts';

/**
 * Servers restart with the new command, or the original one, when the sandbox is turned on or off. Every location
 * has its own copy of the plugin and its own servers, so all live copies reload.
 */
export async function reloadMcp({ shared, config }: Server): Promise<void> {
  if (config().sandboxMcp.length === 0) return;
  await Promise.allSettled(
    shared.copies.map((entry) => entry.reloadMcp().catch((error: unknown) => logError('reloading MCP servers', error))),
  );
}

/** Each location has its own skill list, so all live copies run their skill transform again. */
export async function reloadSkills({ shared }: Server): Promise<void> {
  await Promise.allSettled(
    shared.copies.map((entry) => entry.reloadSkills().catch((error: unknown) => logError('reloading skills', error))),
  );
}
