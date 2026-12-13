import { emptyPathLists } from '../../shared/env.ts';
import { fillSettings, linkNetwork } from '../../shared/options.ts';
import type { Lists } from '../../shared/payload.ts';
import { log, logError } from '../../utils/logs.ts';
import { lockedPaths } from '../../utils/paths.ts';
import type { Core } from '../types.ts';
import { settingsFileOf } from './project-tracked.ts';
import { loadGlobal, loadProject, type ProjectState, refreshShared, saveProject } from './state.ts';

/** The cached state of each project (settings, lists, environment and PATH lists) and the global lists. */
export function createProjects({ shared, config, emit }: Core) {
  const project = (directory: string): ProjectState => {
    let state = shared.projects.get(directory);
    if (!state) {
      state = loadProject(directory, config());
      if (shared.backend?.linkedNetwork) state.settings = linkNetwork(state.settings);
      shared.projects.set(directory, state);
    } else if (Object.keys(state.settings).length < Object.keys(config().defaults).length) {
      state.settings = fillSettings(state.settings, config().defaults);
    }
    // A cached state from an older copy of the plugin has no environment lists.
    state.env ??= { allow: [], deny: [] };
    state.path ??= emptyPathLists();
    // Project-tracked mode: a pull or an edit by hand changed the shared file.
    const seen = state.sharedMtime;
    if (refreshShared(state)) {
      if (shared.backend?.linkedNetwork) state.settings = linkNetwork(state.settings);
      log('settings.reloaded', { directory, file: settingsFileOf(directory) });
      emit('changed', {});
    } else if (state.sharedMtime !== seen && state.sharedError) {
      log('error', { where: 'project settings file', error: state.sharedError });
    }
    return state;
  };

  const globalLists = (): Lists => (shared.global ??= loadGlobal());

  const save = (state: ProjectState) => {
    try {
      saveProject(state);
    } catch (error) {
      logError('saving project state', error);
    }
  };

  /** The paths of the OpenCode config that the config lock keeps read-only for this project (none when it is off). */
  const locked = (directory: string): string[] => {
    const { settings } = project(directory);
    return settings.enabled && settings.lockConfig !== false ? lockedPaths(directory, config().homeLinks) : [];
  };

  /** Own, global and option entries of one project as one set of lists. */
  const allLists = (directory: string): Lists => {
    const own = project(directory).lists;
    const global = globalLists();
    const configured = config();
    return {
      allow: [...own.allow, ...global.allow, ...configured.allow],
      deny: [...own.deny, ...global.deny, ...configured.deny],
    };
  };

  shared.isSandboxed = (directory) => (directory ? project(directory).settings.enabled : false);

  return { project, globalLists, save, locked, allLists };
}
