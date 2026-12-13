import type { Server } from '../context.ts';
import { wrapShell } from '../services/shell.ts';
import { afterExecute, beforeExecute } from '../services/tool-calls.ts';

export const registerToolHooks = (s: Server) =>
  Promise.all([
    s.ctx.tool.hook('execute.before', (event) => beforeExecute(s, event)),
    s.ctx.tool.hook('execute.after', (event) => afterExecute(s, event)),
    s.ctx.shell.hook('create.before', (event) => wrapShell(s, event)),
  ]);
