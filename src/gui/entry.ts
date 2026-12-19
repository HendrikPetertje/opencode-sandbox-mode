/**
 * Sandbox mode desktop part: a cube button in the session header (and in the titlebar on the start screen), the
 * settings dialog with the allow/block lists and the all-sandboxes view, and the network question dialog. It talks to
 * the server only through the RPC in src/rpc.ts. `bun run build` bundles this file into gui/init.js, the entry named by
 * gui/plugin.toml.
 */
import plugin from '@opencode/plugin';
import { setupApp } from './app.ts';

declare const module: { exports: unknown };

module.exports = plugin.defineWindow(setupApp);
