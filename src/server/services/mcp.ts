import { log, logError } from '../../utils/logs.ts';
import { expandHome } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { matchesName, sandboxServer } from '../sandbox/mcp.ts';
import type { McpEditor } from '../types.ts';
import { probe } from './probe.ts';

/** Every location (project) has its own MCP servers and its own copy of this plugin: the servers follow the sandbox of that project. With it off they start as configured. */
const sandboxOn = (s: Server) => s.projects.project(s.fallbackDir()).settings.enabled;

/**
 * One proxy per project for its sandboxed MCP servers. Where there's no bridge for it (Linux), they get no network
 * and this is undefined.
 */
export async function startMcpProxy(s: Server): Promise<number | undefined> {
  if (s.options.sandboxMcp.length === 0 || s.shared.backend?.linkedNetwork) return undefined;
  return s.proxies
    .mcpProxy(s.fallbackDir())
    .then((started) => started.port)
    .catch(() => undefined);
}

/**
 * Local MCP servers listed in `sandboxMcp` only start inside the sandbox while it is on. If it can't start, they
 * don't start at all.
 */
export function transformMcp(s: Server, editor: McpEditor, mcpPort: number | undefined): void {
  const { shared, projects, fallbackDir } = s;
  const config = s.config();
  const names = config.sandboxMcp.map((entry) => entry.name);
  const active = names.length > 0 && sandboxOn(s);
  log('mcp.transform', {
    active,
    patterns: names,
    servers: editor.list().map(([name]) => name),
    projects: [...shared.projects.values()].map((state) => ({
      directory: state.directory,
      enabled: state.settings.enabled,
    })),
    location: fallbackDir(),
  });
  if (!active) return;
  for (const [name, current] of editor.list()) {
    const entry = config.sandboxMcp.find((candidate) => matchesName(name, [candidate.name]));
    if (!entry) continue;
    try {
      if (!shared.probed) probe(s);
      const backend = shared.backend;
      if (shared.problem || !backend) {
        logError(`mcp ${name} not started: ${shared.problem ?? 'no sandbox backend'}`);
        editor.update(name, (server) => void (server.disabled = true));
        continue;
      }
      const result = sandboxServer(name, current, {
        backend,
        args: entry.args,
        proxyPort: mcpPort,
        project: fallbackDir(),
        projectWrite: projects.project(fallbackDir()).settings.mcpProjectWrite,
        credentialPaths: config.credentialPaths.map(expandHome),
        homeLinks: config.homeLinks,
      });
      if (!result.ok) {
        log('mcp.skip', { name, reason: result.reason });
        continue;
      }
      editor.update(name, (server) => void Object.assign(server, result.server));
      log('mcp.sandboxed', { name, command: result.server.command?.slice(0, 2) });
    } catch (error) {
      // Fail closed: a server we meant to sandbox but couldn't doesn't start.
      logError(`mcp ${name}`, error);
      editor.update(name, (server) => void (server.disabled = true));
    }
  }
}
