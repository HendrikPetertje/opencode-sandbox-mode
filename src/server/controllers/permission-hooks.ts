import type { Server } from '../context.ts';
import { checkConfigLock } from '../services/config-lock.ts';
import { checkWebfetch } from '../services/webfetch.ts';

export const registerConfigLock = (s: Server) =>
  s.ctx.permission.hook('evaluate', (event) => checkConfigLock(s, event));

export const registerWebfetchCheck = (s: Server) =>
  s.ctx.permission.hook('evaluate', (event) => checkWebfetch(s, event));
