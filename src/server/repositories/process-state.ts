import { fillSettings, type Options } from '../../shared/options.ts';
import { backendFor } from '../sandbox/backend.ts';
import type { Shared } from '../types.ts';

declare global {
  // Matches GLOBAL_KEY: the declaration needs the literal name.
  var __opencodeSandboxMode: Shared | undefined;
}

/** The state shared by every copy of the plugin in this process, created by the first copy and updated by each next one. */
export function processState(options: Options): Shared {
  // An earlier copy (a hot reload keeps its object) may predate some fields, so each one is filled in below.
  const shared = (globalThis.__opencodeSandboxMode ??= {} as Shared);
  shared.projects ??= new Map();
  shared.runtimes ??= new Map();
  shared.asks ??= new Map();
  shared.sessions ??= new Map();
  shared.running ??= new Map();
  shared.calls ??= new Map();
  shared.mcpProxies ??= new Map();
  shared.externalProxies ??= new Map();
  shared.checked ??= new Set();
  shared.failed ??= new Set();
  shared.copies ??= [];
  shared.options = options;
  // Projects cached by an earlier copy (a hot reload keeps them) start locked again, like after a restart.
  for (const state of shared.projects.values()) {
    state.settings = { ...fillSettings(state.settings, options.defaults), lockConfig: true };
  }
  shared.backend = backendFor(process.platform);
  return shared;
}
