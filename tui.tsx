/**
 * Sandbox mode TUI: a cube in the prompt footer, a settings modal with the
 * allow/block lists, and the "ask" popup for new network hosts. The parts live
 * in src/tui; this file is only the entry OpenCode loads.
 */
import { Plugin } from '@opencode/plugin/tui';
import { setupApp } from './src/tui/app.tsx';

export default Plugin.define({
  id: 'sandbox-mode.tui',
  setup: setupApp,
});
