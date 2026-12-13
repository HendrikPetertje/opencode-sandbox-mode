import type { AskInfo, Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import { AskPopup } from './components/AskPopup.tsx';
import type { State } from './state.ts';

/** The ask popup queue: which popup is open, which asks wait, and sending the answer. */
export function createAsks(state: State) {
  const { context, store, update, rpc, tuiLog, onScreen } = state;
  let askOpen: string | undefined;

  const showNextAsk = () => {
    if (askOpen) return;
    // Only asks for the session on screen; others wait until you switch to it.
    const next = store.asks.find((ask) => onScreen(ask.sessionID));
    if (!next) return;
    askOpen = next.id;
    context.ui.dialog.show(
      () => <AskPopup ask={next} store={store} answer={answer} />,
      () => {
        if (askOpen === next.id) askOpen = undefined;
      },
    );
    context.ui.dialog.set({ size: 'medium', centered: true });
  };

  const answer = async (ask: AskInfo, choice: string) => {
    // Close first: a slow or failed call must not leave the popup looking unanswered.
    update((draft) => void (draft.asks = draft.asks.filter((entry) => entry.id !== ask.id)));
    askOpen = undefined;
    context.ui.dialog.clear();
    try {
      const reply = await Promise.race([
        rpc().answer({ id: ask.id, choice }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('no reply from the server in 5s')), 5000)),
      ]);
      if (!field(reply, 'ok')) {
        context.ui.toast.show({
          variant: 'warning',
          title: 'Sandbox',
          message: `The request for ${ask.target} was already answered or expired.`,
        });
      }
    } catch (error) {
      context.ui.toast.show({
        variant: 'error',
        title: 'Sandbox',
        message: `Couldn't send your answer for ${ask.target}: ${(error as Error)?.message ?? error}`,
      });
    }
    showNextAsk();
  };

  /**
   * Popups follow the server: its `state` lists the open asks of the session's root (so subagent sessions show their
   * root's asks too). New ones are queued and announced; answered or timed-out ones disappear.
   */
  const syncAsks = (payload: Payload) => {
    const open = payload.asks ?? [];
    const fresh = open.filter((ask) => !store.asks.some((entry) => entry.id === ask.id));
    const gone = store.asks.filter(
      (entry) => entry.sessionID === payload.rootID && !open.some((ask) => ask.id === entry.id),
    );
    if (fresh.length === 0 && gone.length === 0) return;
    tuiLog('asks', { rootID: payload.rootID, fresh: fresh.map((ask) => ask.id), gone: gone.map((ask) => ask.id) });
    update((draft) => {
      draft.asks = draft.asks.filter((entry) => !gone.some((ask) => ask.id === entry.id));
      draft.asks.push(...fresh);
    });
    if (askOpen && gone.some((ask) => ask.id === askOpen)) {
      askOpen = undefined;
      context.ui.dialog.clear();
    }
    for (const ask of fresh) {
      void context.attention.notify({
        title: 'Sandbox',
        message: `Allow a connection to ${ask.target}?`,
        notification: { when: 'blurred' },
        sound: { name: 'permission', when: 'always' },
      });
    }
    showNextAsk();
  };

  return { syncAsks, answer };
}
