import { rmSync } from 'node:fs';
import type { ExternalProject } from '../../oc-sandbox-shell-exec/index.ts';
import { mergePathRules } from '../../shared/env.ts';
import { logError } from '../../utils/logs.ts';
import { expandHome } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { listSandboxes, writeLive } from '../repositories/sandboxes.ts';

/**
 * The heartbeat other OpenCodes and `oc-sandbox` read (see repositories/sandboxes.ts): the projects this process has
 * the sandbox on for, with what a terminal outside OpenCode needs to run commands in them. Also starts and stops the
 * per-project proxy for those commands.
 */
export async function beat({ shared, proxies, config }: Server): Promise<void> {
  try {
    const enabled = [...shared.projects.values()].filter((state) => state.settings.enabled);
    const configured = config();
    const external: ExternalProject[] = [];
    const proxied = new Set<string>();
    for (const state of enabled) {
      let proxy: ExternalProject['proxy'];
      if (state.settings.networkOut === 'ask' && shared.backend?.supportsAsk) {
        proxied.add(state.directory);
        const started = await proxies.externalProxy(state.directory).catch(() => undefined);
        if (started) {
          proxy = {
            port: started.port,
            dir: shared.backend.linkedNetwork ? proxies.externalDir(state.directory) : undefined,
          };
        }
      }
      external.push({
        directory: state.directory,
        settings: state.settings,
        env: state.env,
        forwardEnv: configured.forwardEnv,
        path: mergePathRules(
          { drop: configured.pathDrop, prepend: configured.pathPrepend, append: configured.pathAppend },
          state.path,
        ),
        credentialPaths: configured.credentialPaths.map(expandHome),
        homeLinks: configured.homeLinks,
        proxy,
      });
    }
    for (const [directory, proxy] of [...shared.externalProxies]) {
      if (proxied.has(directory)) continue;
      shared.externalProxies.delete(directory);
      void proxy
        .then((started) => started.close())
        .catch(() => {})
        .then(() => rmSync(proxies.externalDir(directory), { recursive: true, force: true }));
    }
    writeLive(
      process.pid,
      enabled.map((state) => state.directory),
      Date.now(),
      external,
    );
  } catch (error) {
    logError('writing the heartbeat', error);
  }
}

export const sandboxList = (input: { directory?: string } | undefined, directory?: string) =>
  listSandboxes({ pid: process.pid, current: directory ?? input?.directory });
