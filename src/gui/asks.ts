import ui from '@opencode/ui';
import type { AskInfo, Payload } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import { errorText } from '../shared/view.ts';
import type { App } from './state.ts';
import { ASK_CHOICES, TONE } from './theme.ts';

export const ASK_DIALOG_ID = 'ask';

/**
 * Popups follow the server: `payload.asks` lists the open asks of the session's root. New ones are queued and
 * announced, answered or timed-out ones go away (and close their dialog), also when another window answered.
 */
export function createAsks(app: App) {
  const Dialog = app.ctx.GetService('Dialog');
  const Notifications = app.ctx.GetService('Notifications');
  const Sessions = app.ctx.GetService('Sessions');
  let asks: AskInfo[] = [];
  const dismissed = new Set<string>();
  let openId: string | undefined;
  let ticking = false;

  const close = (id: string) => {
    if (openId !== id) return;
    openId = undefined;
    Dialog.Close();
  };
  const answer = async (ask: AskInfo, choice: string) => {
    asks = asks.filter((entry) => entry.id !== ask.id);
    close(ask.id);
    try {
      const reply = await Promise.race([
        app.call('answer', { sessionID: ask.sessionID }, { id: ask.id, choice }),
        new Promise<never>((_, reject) => task.delay(5, () => reject(new Error('no reply from the server')))),
      ]);
      if (field(reply, 'ok') === false) app.toast(`The request for ${ask.target} was already answered or expired.`);
    } catch (error) {
      app.toast(`Couldn't send your answer for ${ask.target}: ${errorText(error)}`, 'error');
    }
  };

  const showNext = () => {
    if (openId) return;
    const next = asks.find((ask) => !dismissed.has(ask.id) && app.onScreen(ask.sessionID));
    if (!next) return;
    openId = next.id;
    Dialog.Open(ASK_DIALOG_ID, { id: next.id });
  };
  const tick = () => {
    if (asks.length === 0) {
      ticking = false;
      return;
    }
    if (openId) app.redraw();
    showNext();
    task.delay(1, tick);
  };

  const sync = (payload: Payload) => {
    const open = payload.asks ?? [];
    const fresh = open.filter((ask) => !asks.some((entry) => entry.id === ask.id));
    const gone = asks.filter((entry) => entry.sessionID === payload.rootID && !open.some((ask) => ask.id === entry.id));
    if (fresh.length > 0 || gone.length > 0) {
      asks = [...asks.filter((entry) => !gone.some((ask) => ask.id === entry.id)), ...fresh];
      for (const ask of gone) {
        dismissed.delete(ask.id);
        close(ask.id);
      }
      for (const ask of fresh) {
        const session = Sessions.List().find((s) => s.id === ask.sessionID);
        Notifications.Notify({
          id: ask.id,
          title: 'Sandbox',
          body: `Allow a connection to ${ask.target}?`,
          sessionId: session?.id,
          server: session?.serverId,
        });
      }
    }
    showNext();
    if (asks.length > 0 && !ticking) {
      ticking = true;
      task.delay(1, tick);
    }
  };

  /** What the dialog's Esc does: the question is not asked again; the server refuses it when the time is up. */
  const dismiss = () => {
    if (!openId) return;
    dismissed.add(openId);
    openId = undefined;
  };

  const render = (view: View, props: DialogProps<{ id?: string }>) => {
    const ask = asks.find((entry) => entry.id === props.data?.id);
    return view.Memo('ask', `${app.version()}:${ask?.id}:${Math.floor(Date.now() / 1000)}`, () => {
      if (!ask) return ui.text('This question was answered.', { color: TONE.muted });
      const left = Math.max(0, Math.ceil((ask.deadline - Date.now()) / 1000));
      return ui.col({ w: 'full', gap: 8, pad: 12 }, [
        ui.text(`Allow a connection to ${ask.target}?`, { weight: 'bold', size: 18, wrap: true, w: 'full' }),
        ui.text(`${ask.directory} · refused in ${left}s without an answer`, {
          color: TONE.muted,
          size: 12,
          wrap: true,
          w: 'full',
        }),
        ...(ask.command
          ? [ui.text(ask.command, { mono: true, color: TONE.muted, size: 12, wrap: true, w: 'full', selectable: true })]
          : []),
        ui.text('Always allow / block saves this exact host and port in the project list.', {
          color: TONE.muted,
          size: 12,
          wrap: true,
          w: 'full',
        }),
        ui.row(
          { gap: 6, wrap: true, justify: 'end' },
          ASK_CHOICES.map((entry) =>
            ui.button({
              key: `ask-${entry.choice}`,
              text: entry.label,
              size: 'small',
              variant: entry.variant,
              onPress: () => void answer(ask, entry.choice),
            }),
          ),
        ),
      ]);
    });
  };

  return { sync, render, dismiss };
}
