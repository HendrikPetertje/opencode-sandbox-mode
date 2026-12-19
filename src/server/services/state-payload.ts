import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { COMMAND, guide, PREFIX, PREFIX_PLACEHOLDER } from '../../oc-sandbox-shell-exec/config.ts';
import { SETTING_ROWS } from '../../shared/options.ts';
import { json } from '../../utils/json.ts';
import { stateDir } from '../../utils/paths.ts';
import type { Server } from '../context.ts';
import { sandboxDirOf } from '../repositories/project-tracked.ts';
import { countSandboxes } from '../repositories/sandboxes.ts';
import { hasProjectFiles, homeDir } from '../repositories/state.ts';
import { askPayload } from './asks.ts';
import { probe } from './probe.ts';

/** What a window shows (the `state` RPC): it can't read the server's state, the filesystem or the environment itself. */
export async function statePayload(s: Server, input: { sessionID?: string; directory?: string }) {
  const { shared, options, projects, sessions, fallbackDir } = s;
  const info = input.sessionID ? await sessions.info(input.sessionID, input.directory) : undefined;
  const directory = info?.directory ?? input.directory ?? fallbackDir();
  const state = projects.project(directory);
  if (!shared.probed) probe(s);
  return json({
    directory,
    rootID: info?.rootID ?? null,
    enabled: state.settings.enabled,
    settings: state.settings,
    rows: SETTING_ROWS,
    files: { home: homeDir(directory), exists: hasProjectFiles(directory) },
    sandboxCount: countSandboxes(),
    home: homedir(),
    stateDir: stateDir(),
    stateDirLabel: stateDir().startsWith(`${homedir()}/`) ? `~/${stateDir().slice(homedir().length + 1)}` : stateDir(),
    command: { name: COMMAND, prefix: PREFIX, placeholder: PREFIX_PLACEHOLDER, guide: guide() },
    lists: {
      project: state.lists,
      global: projects.globalLists(),
      config: { allow: options.allow, deny: options.deny },
      env: state.env,
      envConfig: options.forwardEnv,
      path: state.path,
      pathConfig: { prepend: options.pathPrepend, append: options.pathAppend, drop: options.pathDrop },
    },
    tracked: {
      dir: sandboxDirOf(directory),
      exists: existsSync(sandboxDirOf(directory)),
      error: state.sharedError ?? null,
    },
    keybind: options.keybind,
    logRetentionDays: options.logRetentionDays,
    failed: info ? shared.failed.has(info.rootID) : false,
    problem: shared.problem ?? null,
    backend: shared.backend?.name ?? null,
    askSupported: shared.backend?.supportsAsk ?? false,
    linkedNetwork: shared.backend?.linkedNetwork ?? false,
    asks: [...shared.asks.values()]
      .filter((ask) => (info ? ask.sessionID === info.rootID : ask.directory === directory))
      .map(askPayload),
  });
}
