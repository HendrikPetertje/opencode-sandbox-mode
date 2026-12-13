/**
 * Sandbox mode desktop part: a cube button in the session header (and in the
 * titlebar on the start screen) and the settings dialog with the allow/block
 * lists and the all-sandboxes view. Talks to the server only through the RPC in
 * src/rpc.ts. The parts live in src/gui; this file is only the entry the vite
 * build bundles.
 */
import { Plugin } from '@opencode/plugin/gui';
import { setupApp } from './src/gui/app.tsx';
import { declarations } from './src/gui/declarations.ts';

export default Plugin.define({ ...declarations, setup: setupApp });
