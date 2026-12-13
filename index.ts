/**
 * Sandbox mode: runs the agent's shell commands in an OS sandbox (Seatbelt on macOS, bubblewrap on Linux), opt-in per
 * project. Each session gets its own sandbox runtime (network proxy, one-off answers), released when its tab closes or
 * after a while without use. See README.md and docs/.
 *
 * This file only wires the parts in src/server together: controllers (the entry points OpenCode and the windows call),
 * services (the decisions), repositories (state, files and everything we ask OpenCode).
 */
import { Plugin } from '@opencode/plugin';
import { createServer } from './src/server/context.ts';
import { registerConfigLock, registerWebfetchCheck } from './src/server/controllers/permission-hooks.ts';
import { registerRpc } from './src/server/controllers/rpc.ts';
import { startTimers } from './src/server/controllers/timers.ts';
import { registerToolHooks } from './src/server/controllers/tool-hooks.ts';
import { registerMcp, registerSkill } from './src/server/controllers/transforms.ts';

export default Plugin.define({
  id: 'sandbox-mode',
  async setup(ctx) {
    const server = createServer(ctx);
    const rpc = await registerRpc(server);
    startTimers(server);
    const toolHooks = await registerToolHooks(server);
    const configLock = await registerConfigLock(server);
    const skill = await registerSkill(server);
    const mcp = await registerMcp(server);
    const webfetch = await registerWebfetchCheck(server);

    return async () => {
      await Promise.allSettled([
        rpc.dispose(),
        ...toolHooks.map((hook) => hook.dispose()),
        configLock.dispose(),
        webfetch.dispose(),
        mcp.dispose(),
        skill.dispose(),
      ]);
    };
  },
});
