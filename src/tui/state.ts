import type { Plugin } from '@opencode/plugin/tui';
import { type RpcMethod, SandboxMode } from '../rpc.ts';
import { type AskInfo, isPayload, type Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import type { ListView } from '../shared/view.ts';

export type Context = Plugin.Context;

const initial = { states: {} as Record<string, Payload>, keybind: '<leader>o', asks: [] as AskInfo[], now: Date.now() };
export type Store = typeof initial;

/** The store, the RPC glue and the server's events. `dispose` drops the subscriptions. */
export function createState(context: Context) {
  const [store, update] = context.storage.memory('sandbox-mode', { initial });
  const rpc = () => context.client.rpc(SandboxMode);
  /** Popup routing and RPC failures: the server writes them to ~/.local/state/opencode-sandbox-mode/tui.log. */
  const tuiLog = (event: string, data: Record<string, unknown>) =>
    void rpc()
      .log({ event, pid: process.pid, data })
      .catch(() => {});
  const currentSession = () => {
    const route = context.ui.router.current();
    return route?.type === 'session' ? route.sessionID : undefined;
  };
  const key = (sessionID: string | undefined) => sessionID ?? 'home';
  const directory = () => context.location?.directory ?? context.data.location.default()?.directory;
  /** Whether `sessionID` (a root session) is the one on screen, or the root of the subagent on screen. */
  const onScreen = (sessionID: string | undefined) => {
    const current = currentSession();
    return !!sessionID && !!current && (current === sessionID || store.states[key(current)]?.rootID === sessionID);
  };

  /** Set by the app: reacts to the open asks that come with a state (see asks.ts). */
  const hooks: { asks?: (payload: Payload) => void } = {};
  const keep = (sessionID: string | undefined, payload: unknown) => {
    if (!isPayload(payload)) return;
    update((draft) => {
      draft.states[key(sessionID)] = payload;
      if (typeof payload.keybind === 'string') draft.keybind = payload.keybind;
    });
    if (sessionID && sessionID === currentSession()) hooks.asks?.(payload);
  };
  const refresh = async (sessionID: string | undefined) => {
    try {
      keep(sessionID, await rpc().state({ sessionID, directory: directory() }));
    } catch (error) {
      // The server registers its RPC a moment after the TUI starts; the next `changed` event retries.
      if (field(error, 'type') !== 'rpc.unavailable') console.error('[sandbox-mode] refresh', error);
    }
  };
  const call = async (method: RpcMethod, sessionID: string | undefined, input: Record<string, unknown>) => {
    try {
      const reply = await rpc()[method]({ sessionID, directory: directory(), ...input });
      keep(sessionID, reply);
      const failed = field(reply, 'failed');
      if (typeof failed === 'string') context.ui.toast.show({ variant: 'error', title: 'Sandbox', message: failed });
    } catch (error) {
      console.error(`[sandbox-mode] ${method}`, error);
    }
  };
  /** Opens a folder in the file manager; the server spawns it. Shows the reason when it can't. */
  const openFolder = async (which: 'state' | 'tracked', sessionID?: string): Promise<void> => {
    try {
      const reply = await rpc().openFolder({ which, sessionID, directory: directory() });
      if (!field(reply, 'ok'))
        context.ui.toast.show({
          variant: 'warning',
          title: 'Sandbox',
          message: String(field(reply, 'reason') ?? "Couldn't open the folder."),
        });
    } catch (error) {
      context.ui.toast.show({
        variant: 'error',
        title: 'Sandbox',
        message: `Couldn't open the folder: ${(error as Error)?.message ?? error}`,
      });
    }
  };

  const unsubscribers: (() => void)[] = [];
  /** RPC events arrive as `{ type, data, … }`; handlers get `data`. */
  const listen = (event: 'ask' | 'changed' | 'failed' | 'halted', handler: (payload: unknown) => void) => {
    try {
      unsubscribers.push(rpc().events.on(event, (envelope) => handler(envelope.data)));
    } catch (error) {
      tuiLog('events.on failed', { event, error: String((error as Error)?.message ?? error) });
    }
  };
  listen('changed', () => {
    const ids = new Set([...Object.keys(store.states), key(currentSession())]);
    for (const id of ids) void refresh(id === 'home' ? undefined : id);
  });

  const dispose = () => {
    for (const stop of unsubscribers) stop();
  };
  return {
    context,
    store,
    update,
    rpc,
    tuiLog,
    currentSession,
    key,
    directory,
    onScreen,
    hooks,
    keep,
    refresh,
    call,
    openFolder,
    listen,
    dispose,
  };
}
export type State = ReturnType<typeof createState>;

/** Everything the components share: the state plus the actions that live in the app. */
export interface App extends State {
  /** `sandboxEntry` opens the list of all sandboxes with that entry selected (`selected` stays the settings row). */
  open: (sessionID: string | undefined, view?: ListView, selected?: number, sandboxEntry?: number) => void;
  answer: (ask: AskInfo, choice: string) => Promise<void>;
}
