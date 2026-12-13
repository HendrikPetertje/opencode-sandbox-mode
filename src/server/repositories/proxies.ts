import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { logError } from '../../utils/logs.ts';
import { projectHash, stateDir } from '../../utils/paths.ts';
import { BRIDGE_SOCKET, findForwarder, prepareBridge } from '../sandbox/bridge.ts';
import { type SandboxProxy, startProxy } from '../sandbox/proxy.ts';
import type { Core, Runtime } from '../types.ts';

/**
 * The network proxies: one per session, one per project for `oc-sandbox` commands and one per project for sandboxed MCP
 * servers. They outlive the copy that started them, so they decide through the newest live copy.
 */
export function createProxies({ shared, latest }: Core) {
  /** Linux: the folder holding this runtime's proxy socket and forwarder, bind-mounted into the sandbox. */
  const bridgeDir = (entry: Runtime) => join(stateDir(), 'run', projectHash(entry.sessionID));

  /** Linux: the folder with the proxy socket and forwarder for `oc-sandbox` commands in a project. */
  const externalDir = (directory: string) => join(stateDir(), 'run', projectHash(`external\u0000${directory}`));

  /** Linux: where the forwarder and the proxy's unix socket go, when the backend needs a bridge. */
  const bridgeFor = (dir: string): string | undefined => {
    const forwarder = shared.backend?.linkedNetwork ? findForwarder() : undefined;
    if (!forwarder) return undefined;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    prepareBridge(dir, forwarder);
    return join(dir, BRIDGE_SOCKET);
  };

  const sessionProxy = (entry: Runtime): Promise<SandboxProxy> => {
    if (!entry.proxy) {
      const unixPath = bridgeFor(bridgeDir(entry));
      entry.proxy = startProxy(async (target) => {
        entry.lastUsed = Date.now();
        const copy = latest();
        return copy ? copy.decide(entry.sessionID, target) : false;
      }, unixPath);
      entry.proxy.catch((error) => {
        logError('starting the proxy', error);
        entry.proxy = undefined;
      });
    }
    return entry.proxy;
  };

  const externalProxy = (directory: string): Promise<SandboxProxy> => {
    let proxy = shared.externalProxies.get(directory);
    if (!proxy) {
      const unixPath = bridgeFor(externalDir(directory));
      proxy = startProxy(async (target) => (await latest()?.decideExternal(directory, target)) ?? false, unixPath);
      shared.externalProxies.set(directory, proxy);
      proxy.catch((error) => {
        logError('starting the oc-sandbox proxy', error);
        shared.externalProxies.delete(directory);
      });
    }
    return proxy;
  };

  const mcpProxy = (directory: string): Promise<SandboxProxy> => {
    let proxy = shared.mcpProxies.get(directory);
    if (!proxy) {
      proxy = startProxy(async (target) => (await latest()?.decideMcp(directory, target)) ?? false);
      shared.mcpProxies.set(directory, proxy);
      proxy.catch((error) => {
        logError('starting the MCP proxy', error);
        shared.mcpProxies.delete(directory);
      });
    }
    return proxy;
  };

  return { bridgeDir, externalDir, sessionProxy, externalProxy, mcpProxy };
}
