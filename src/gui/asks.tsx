import { createSignal } from 'solid-js';
import type { AskInfo, Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import { errorText } from '../shared/view.ts';
import { AskDialog } from './components/AskDialog.tsx';
import type { State } from './state.ts';

/**
 * Popups follow the server: `state.asks` lists the open asks of the session's root. New ones are queued and
 * announced, answered or timed-out ones go away (and close their dialog), also when another window answered.
 */
export function createAsks(state: State) {
  const { ctx, rpc, toast } = state;
  const [asks, setAsks] = createSignal<AskInfo[]>([]);
  const [now, setNow] = createSignal(Date.now());
  const dismissed = new Set<string>();
  let askOpen: { id: string; handle: { close(): void } } | undefined;

  const closeAsk = (id: string) => {
    if (askOpen?.id !== id) return;
    const open = askOpen;
    askOpen = undefined;
    open.handle.close();
  };
  const answer = async (ask: AskInfo, choice: string) => {
    setAsks((list) => list.filter((entry) => entry.id !== ask.id));
    closeAsk(ask.id);
    try {
      const reply = await Promise.race([
        rpc().answer({ id: ask.id, choice }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('no reply from the server')), 5000)),
      ]);
      if (field(reply, 'ok') === false) toast(`The request for ${ask.target} was already answered or expired.`);
    } catch (error) {
      toast(`Couldn't send your answer for ${ask.target}: ${errorText(error)}`, 'error');
    }
  };
  const showNextAsk = () => {
    if (askOpen) return;
    const next = asks().find((ask) => !dismissed.has(ask.id) && state.onScreen(ask.sessionID));
    if (!next) return;
    const handle = ctx.dialogs.open(() => (
      <AskDialog
        ctx={ctx}
        ask={next}
        now={now}
        answer={answer}
        closed={() => {
          // Closed without an answer (escape): don't pop it up again; the server refuses it when the time is up.
          if (askOpen?.id === next.id) {
            askOpen = undefined;
            dismissed.add(next.id);
          }
        }}
      />
    ));
    askOpen = { id: next.id, handle };
  };
  const sync = (payload: Payload) => {
    const open = payload.asks ?? [];
    const known = asks();
    const fresh = open.filter((ask) => !known.some((entry) => entry.id === ask.id));
    const gone = known.filter(
      (entry) => entry.sessionID === payload.rootID && !open.some((ask) => ask.id === entry.id),
    );
    if (fresh.length > 0 || gone.length > 0) {
      setAsks((list) => [...list.filter((entry) => !gone.some((ask) => ask.id === entry.id)), ...fresh]);
      for (const ask of gone) {
        dismissed.delete(ask.id);
        closeAsk(ask.id);
      }
      for (const ask of fresh) {
        const target = ctx.sessions.list().find((s) => s.id === ask.sessionID);
        void ctx.attention.notify({
          title: 'Sandbox',
          message: `Allow a connection to ${ask.target}?`,
          id: ask.id,
          ...(target ? { session: { server: target.server.id, id: target.id } } : {}),
        });
      }
    }
    showNextAsk();
  };
  const ticker = setInterval(() => {
    if (asks().length === 0) return;
    setNow(Date.now());
    showNextAsk();
  }, 500);

  return {
    sync,
    dispose: () => {
      clearInterval(ticker);
      askOpen?.handle.close();
    },
  };
}
