import { log } from '../utils/logs.ts';
import { resolveOptions } from './config.ts';
import { processState } from './repositories/process-state.ts';
import { createProjects } from './repositories/projects.ts';
import { createProxies } from './repositories/proxies.ts';
import { createRuntimes } from './repositories/runtimes.ts';
import { createSessions } from './repositories/sessions.ts';
import type { Core, Ctx } from './types.ts';

/** Everything the services and controllers share, built once in `setup`. */
export interface Server extends Core {
  projects: ReturnType<typeof createProjects>;
  sessions: ReturnType<typeof createSessions>;
  proxies: ReturnType<typeof createProxies>;
  runtimes: ReturnType<typeof createRuntimes>;
}

export function createServer(ctx: Ctx): Server {
  const { options, warning } = resolveOptions(ctx.options as Record<string, unknown>);
  if (warning) log('error', { where: 'extends', error: warning });
  const shared = processState(options);
  const latest = () => shared.copies.at(-1);
  const core: Core = {
    ctx,
    options,
    shared,
    config: () => shared.options ?? options,
    fallbackDir: () => ctx.location?.directory ?? process.cwd(),
    latest,
    emit: (event, payload) => latest()?.emit(event, payload),
  };
  const proxies = createProxies(core);
  return {
    ...core,
    projects: createProjects(core),
    sessions: createSessions(core),
    proxies,
    runtimes: createRuntimes(core, proxies),
  };
}
