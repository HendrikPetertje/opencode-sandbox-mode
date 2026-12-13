import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { forwardedEnv, mergePathRules } from '../../shared/env.ts';
import { logError } from '../../utils/logs.ts';
import { filterPath } from '../../utils/path-filter.ts';
import { expandHome, linkIntoHome } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { sandboxDirOf } from '../repositories/project-tracked.ts';
import { homeDir } from '../repositories/state.ts';
import { quote, type Spec } from '../sandbox/backend.ts';
import { findForwarder } from '../sandbox/bridge.ts';
import { syncProjectHome } from '../sandbox/home-sync.ts';
import { proxyEnv } from '../sandbox/mcp.ts';
import type { ShellEvent } from '../types.ts';
import { shellOwner } from './owners.ts';
import { probe } from './probe.ts';

/**
 * Rewrites a shell command (`create.before`) so it runs in the sandbox: a clean environment handed over with `env -i`,
 * the sandbox home, and in ask mode the proxy. Fails closed: a command we meant to sandbox but couldn't wrap doesn't run.
 */
export async function wrapShell(s: Server, event: ShellEvent): Promise<void> {
  const { shared, projects, runtimes, proxies, config } = s;
  try {
    const owner = shellOwner(s, event.cwd);
    const state = projects.project(owner.directory);
    if (!state.settings.enabled) return;
    if (!shared.probed) probe(s);
    if (shared.problem || !shared.backend) return;
    const { settings } = state;
    const configured = config();
    const home = settings.syntheticHome ? homeDir(owner.directory) : undefined;
    if (home) {
      mkdirSync(home, { recursive: true });
      linkIntoHome(home, configured.homeLinks, configured.credentialPaths.map(expandHome));
      if (settings.storage === 'project') {
        try {
          syncProjectHome(owner.directory, home);
        } catch (error) {
          logError('copying homeDir into the sandbox home', error);
        }
      }
    }
    // The command only gets the environment the settings allow: it is rebuilt from scratch and handed over with `env -i`.
    const env = forwardedEnv(
      { ...process.env, ...event.env },
      { mode: settings.forwardEnvMode, allow: state.env.allow, deny: state.env.deny, always: configured.forwardEnv },
    );
    env.HOME = home ?? event.env.HOME ?? process.env.HOME ?? homedir();
    env.PATH = filterPath(
      env.PATH,
      mergePathRules(
        { drop: configured.pathDrop, prepend: configured.pathPrepend, append: configured.pathAppend },
        state.path,
      ),
      { sandbox: home ?? homedir(), real: homedir(), project: owner.directory },
    );
    const spec: Spec = {
      project: owner.directory,
      cwd: event.cwd,
      shell: event.shell,
      command: event.command,
      settings,
      home,
      credentialPaths: configured.credentialPaths.map(expandHome),
      lockedPaths: projects.locked(owner.directory),
      readOnlyDir: sandboxDirOf(owner.directory),
    };
    // Ask mode. A command of the agent goes through its session's proxy. Your own commands (`!` in OpenCode) have no
    // session: they use the project's proxy, like `oc-sandbox`, and the popup goes to the session used last.
    if (settings.networkOut === 'ask' && shared.backend.supportsAsk) {
      const proxy = owner.sessionID
        ? await proxies.sessionProxy(runtimes.runtime(owner.sessionID, owner.directory))
        : await proxies.externalProxy(owner.directory);
      spec.proxyPort = proxy.port;
      // Linux: the sandbox's own 127.0.0.1:<port> is served by the forwarder, which talks to the proxy's socket.
      const forwarder = shared.backend.linkedNetwork ? findForwarder() : undefined;
      if (forwarder) {
        const dir = owner.sessionID
          ? proxies.bridgeDir(runtimes.runtime(owner.sessionID, owner.directory))
          : proxies.externalDir(owner.directory);
        spec.bridge = { dir, port: proxy.port, forwarder };
      }
      Object.assign(env, proxyEnv(proxy.port, settings.localhost));
    }
    env.OPENCODE_SANDBOX = shared.backend.name;
    for (const name of Object.keys(event.env)) delete event.env[name];
    Object.assign(event.env, env);
    const assignments = Object.entries(env).map(([name, value]) => quote(`${name}=${value}`));
    event.command = `/usr/bin/env -i ${assignments.join(' ')} ${shared.backend.wrap(spec)}`;
  } catch (error) {
    // Fail closed: a command we meant to sandbox but couldn't wrap doesn't run.
    logError('create.before', error);
    event.command = `echo 'opencode sandbox: could not start the sandbox for this command' >&2; exit 126`;
  }
}
