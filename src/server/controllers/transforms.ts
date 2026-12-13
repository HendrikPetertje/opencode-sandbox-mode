import type { Server } from '../context.ts';
import { startMcpProxy, transformMcp } from '../services/mcp.ts';
import { transformSkill } from '../services/skill.ts';

export const registerSkill = (s: Server) => s.ctx.skill.transform((editor) => transformSkill(s, editor));

/** The MCP proxy starts first: the servers' commands are rewritten with its port. */
export async function registerMcp(s: Server) {
  const port = await startMcpProxy(s);
  return s.ctx.mcp.transform((editor) => transformMcp(s, editor, port));
}
