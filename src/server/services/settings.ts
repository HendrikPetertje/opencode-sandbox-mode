import { adjust, type SettingKey } from '../../shared/options.ts';
import { log, logError } from '../../utils/logs.ts';
import type { Server } from '../context.ts';
import { setStorage } from '../repositories/state.ts';
import type { SettingInput, WindowInput } from '../types.ts';
import { beat } from './heartbeat.ts';
import { reloadMcp, reloadSkills } from './reload.ts';
import { statePayload } from './state-payload.ts';

const projectOf = async (s: Server, input: WindowInput | undefined) =>
  s.projects.project(await s.sessions.dirOf(input));

export async function toggle(s: Server, input: WindowInput | undefined) {
  const state = await projectOf(s, input);
  // Turning the sandbox on always switches the config lock back on.
  state.settings = { ...state.settings, enabled: !state.settings.enabled, lockConfig: true };
  s.projects.save(state);
  s.emit('changed', {});
  await beat(s);
  await reloadMcp(s);
  await reloadSkills(s);
  return statePayload(s, input ?? {});
}

export async function setSetting(s: Server, input: SettingInput | undefined) {
  const state = await projectOf(s, input);
  const key = input?.key as SettingKey;
  if (key in state.settings && key !== ('enabled' as string)) {
    // `value` (from the desktop dropdowns) sets an exact value; without it `step` cycles, as in the TUI.
    const want = typeof input?.value === 'string' ? input.value : undefined;
    if (want !== undefined && state.settings[key] === want) return statePayload(s, input ?? {});
    if (key === 'storage') {
      const target = state.settings.storage === 'project' ? 'local' : 'project';
      try {
        const { created } = setStorage(state, target);
        log('storage.switched', { directory: state.directory, to: target, created });
      } catch (error) {
        logError('switching where the settings are stored', error);
        state.settings = { ...state.settings, storage: state.settings.storage === 'project' ? 'local' : 'project' };
        s.emit('changed', {});
        return {
          ...(await statePayload(s, input ?? {})),
          failed: `Couldn't switch: ${(error as Error)?.message ?? error}`,
        };
      }
      s.emit('changed', {});
      await beat(s);
      return statePayload(s, input ?? {});
    }
    const linkedNetwork = s.shared.backend?.linkedNetwork ?? false;
    if (want !== undefined) {
      let next = state.settings;
      for (let i = 0; i < 4 && next[key] !== want; i++) next = adjust(next, key, 1, linkedNetwork);
      state.settings = next;
    } else state.settings = adjust(state.settings, key, input?.step === -1 ? -1 : 1, linkedNetwork);
    s.projects.save(state);
    await beat(s);
    // MCP servers get their command (and the project folder as writable) when they start.
    if (key === 'mcpProjectWrite') await reloadMcp(s);
  }
  s.emit('changed', {});
  return statePayload(s, input ?? {});
}
