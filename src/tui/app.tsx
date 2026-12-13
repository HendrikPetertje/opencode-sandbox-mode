import { createEffect, createRoot } from 'solid-js';
import { isAskInfo } from '../shared/payload.ts';
import { field } from '../shared/values.ts';
import type { ListView } from '../shared/view.ts';
import { createAsks } from './asks.tsx';
import { FooterIcon } from './components/FooterIcon.tsx';
import { Modal } from './components/Modal.tsx';
import { type App, type Context, createState } from './state.ts';

/** Builds the state, registers the footer slot, the open command and the server's events. Returns the cleanup. */
export function setupApp(context: Context) {
  const state = createState(context);
  const { store, update, rpc, currentSession, listen, onScreen, refresh } = state;
  const asks = createAsks(state);
  state.hooks.asks = asks.syncAsks;

  const open = (sessionID: string | undefined, view?: ListView, selected = 0, sandboxEntry?: number) => {
    void refresh(sessionID);
    context.ui.dialog.show(() => (
      <Modal app={app} sessionID={sessionID} view={view} selected={selected} sandboxEntry={sandboxEntry} />
    ));
  };
  const app: App = { ...state, open, answer: asks.answer };

  const stopFooter = context.ui.slot({
    append: 'prompt.footer.status',
    render: () => {
      const route = context.ui.router.current();
      if (route?.type === 'session') return <FooterIcon app={app} sessionID={route.sessionID} />;
      return route?.type === 'home' ? <FooterIcon app={app} /> : null;
    },
  });

  // The server decides which session an ask belongs to; refreshing the session on screen shows it (see syncAsks).
  // A window that has the session in a tab but shows something else gets a toast that opens it; the popup follows.
  listen('ask', (payload) => {
    void refresh(currentSession());
    if (!isAskInfo(payload)) return;
    const ask = payload;
    if (!ask.sessionID || onScreen(ask.sessionID)) return;
    const inTab = context.ui.tabs.enabled() && context.ui.tabs.list().some((tab) => tab.sessionID === ask.sessionID);
    if (!inTab && !(ask.directory && ask.directory === state.directory())) return;
    context.ui.toast.show({
      variant: 'warning',
      message: `Sandbox: allow a connection to ${ask.target}?`,
      sessionID: ask.sessionID,
      duration: 15_000,
    });
  });
  listen('failed', (payload) => {
    const sessionID = field(payload, 'sessionID');
    if (typeof sessionID !== 'string' || !onScreen(sessionID)) return void refresh(currentSession());
    const message = `The sandbox can't start (${field(payload, 'reason')}). Commands run WITHOUT it in ${field(payload, 'delaySeconds')}s; press esc to stop.`;
    context.ui.toast.show({
      variant: 'error',
      title: 'Sandbox',
      message,
      duration: 10_000,
      sessionID,
    });
    void context.attention.notify({ title: 'Sandbox', message, sound: { name: 'error' } });
    void refresh(currentSession());
  });
  listen('halted', (payload) => {
    const sessionID = field(payload, 'sessionID');
    if (typeof sessionID !== 'string' || !onScreen(sessionID)) return;
    const message = `No answer for ${field(payload, 'target')}: the connection was refused and the agent stopped. Prompt again to retry.`;
    context.ui.toast.show({ variant: 'warning', title: 'Sandbox', message, duration: 10_000 });
    void context.attention.notify({ title: 'Sandbox', message, sound: { name: 'error' } });
  });

  const ticker = setInterval(() => {
    if (store.asks.length > 0) update((draft) => void (draft.now = Date.now()));
  }, 500);

  void refresh(currentSession());

  // Closing a session tab releases its sandbox runtime (proxy, one-off answers). Without tabs, the server's idle sweep does it.
  let openTabs = new Set<string>();
  const stopTabs = createRoot((dispose) => {
    createEffect(() => {
      if (!context.ui.tabs.enabled()) return;
      const now = new Set(context.ui.tabs.list().map((tab) => tab.sessionID));
      for (const sessionID of openTabs) {
        if (!now.has(sessionID))
          void rpc()
            .release({ sessionID })
            .catch(() => {});
      }
      openTabs = now;
    });
    return dispose;
  });

  context.keymap.layer(() => ({
    mode: 'global',
    commands: [
      {
        id: 'sandbox-mode.open',
        title: 'Sandbox settings',
        group: 'Sandbox',
        bind: store.keybind,
        palette: true,
        slash: { name: 'sandbox' },
        run: () => open(currentSession()),
      },
    ],
    bindings: ['sandbox-mode.open'],
  }));

  return () => {
    clearInterval(ticker);
    stopTabs();
    state.dispose();
    stopFooter?.();
  };
}
