import { SandboxMode } from '../../rpc.ts';
import { isRecord } from '../../shared/values.ts';
import { configFile } from '../../utils/config-file.ts';
import { json } from '../../utils/json.ts';
import { log, logError } from '../../utils/logs.ts';
import type { Server } from '../context.ts';
import { answerAsk } from '../services/asks.ts';
import { listAllSandboxes, openKnownFolder, removeFiles, removeSandbox } from '../services/files.ts';
import { listAdd, listEdit, listPromote, listRemove } from '../services/lists.ts';
import { decide, decideExternal, decideMcp } from '../services/network.ts';
import { setSetting, toggle } from '../services/settings.ts';
import { statePayload } from '../services/state-payload.ts';
import type {
  AnswerInput,
  Copy,
  FolderInput,
  ListInput,
  LogInput,
  SandboxInput,
  SessionID,
  SettingInput,
  WindowInput,
} from '../types.ts';

/** Registers the RPC the TUI and the desktop window talk to, and this copy's entry in the list of live copies. */
export async function registerRpc(s: Server) {
  // The RPC schemas are loose objects (src/rpc.ts), so each handler reads its input as the shape its window sends.
  const registration = await s.ctx.rpc.register(SandboxMode, {
    state: async (input) => statePayload(s, input as WindowInput),
    toggle: async (input) => toggle(s, input as WindowInput),
    setSetting: async (input) => setSetting(s, input as SettingInput),
    listAdd: async (input) => listAdd(s, input as ListInput),
    listEdit: async (input) => listEdit(s, input as ListInput),
    listRemove: async (input) => listRemove(s, input as ListInput),
    listPromote: async (input) => listPromote(s, input as ListInput),
    answer: async (input) => answerAsk(s, input as AnswerInput),
    removeFiles: async (input) => removeFiles(s, input as WindowInput),
    sandboxes: async (input) => listAllSandboxes(s, input as WindowInput),
    removeSandbox: async (input) => removeSandbox(s, input as SandboxInput),
    openFolder: async (input) => openKnownFolder(s, input as FolderInput),
    configFile: async () => ({ path: configFile() }),
    log: async (input) => {
      const { event, pid, data } = input as LogInput;
      log(String(event ?? 'event'), { pid, ...(isRecord(data) ? data : {}) }, 'tui');
      return json({ ok: true });
    },
    release: async (input) => {
      const { sessionID } = input as WindowInput;
      if (typeof sessionID === 'string') {
        const { rootID } = await s.sessions.info(sessionID);
        await s.runtimes.release(rootID, 'tab closed');
      }
      return { ok: true };
    },
  });

  const copy: Copy = {
    emit: (event, payload) =>
      void registration.events.emit(event, json(payload)).catch((error: unknown) => logError(`emit ${event}`, error)),
    interrupt: (sessionID) => s.ctx.session.interrupt({ sessionID: sessionID as SessionID }),
    decide: (sessionID, target, command, quiet) => decide(s, sessionID, target, command, quiet),
    decideMcp: (directory, target) => decideMcp(s, directory, target),
    decideExternal: (directory, target) => decideExternal(s, directory, target),
    reloadMcp: () => s.ctx.mcp.reload(),
    reloadSkills: () => s.ctx.skill.reload(),
  };
  s.shared.copies.push(copy);

  return {
    dispose: async () => {
      s.shared.copies = s.shared.copies.filter((entry) => entry !== copy);
      await registration.dispose();
    },
  };
}
