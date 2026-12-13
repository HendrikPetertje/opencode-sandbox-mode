import { usePlugin } from '@opencode/plugin/tui';
import { type ScrollBoxRenderable, TextAttributes } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/solid';
import { createEffect, createSignal, Show } from 'solid-js';
import { type SandboxInfo, sandboxReply } from '../../shared/payload.ts';
import { DOUBLE_TAP_MS, type ListView, list0, listEntries, listKey, listTitle } from '../../shared/view.ts';
import { copyCommand, promptPattern, removeFiles, wipeSandbox } from '../actions.ts';
import type { App } from '../state.ts';
import { COLOR, DIALOG_CHROME, ICON, MODAL_MARGIN, MODAL_MIN, WIDE_MODAL_MIN_COLUMNS } from '../theme.ts';
import { ListEditor } from './ListEditor.tsx';
import { SandboxesView } from './SandboxesView.tsx';
import { SettingsView } from './SettingsView.tsx';

export const Modal = (props: {
  app: App;
  sessionID: string | undefined;
  view?: ListView;
  selected: number;
  sandboxEntry?: number;
}) => {
  const { app } = props;
  const { context, call } = app;
  const ctx = usePlugin();
  const dims = useTerminalDimensions();
  const height = () => Math.max(MODAL_MIN, Math.min(26, dims().height - 2 * MODAL_MARGIN - DIALOG_CHROME));
  // Wider when the terminal has room (also when it is resized); the label column and the lists need it.
  createEffect(() =>
    context.ui.dialog.set({ size: dims().width >= WIDE_MODAL_MIN_COLUMNS ? 'xlarge' : 'large', centered: true }),
  );
  const state = () => app.store.states[app.key(props.sessionID)];
  const [view, setView] = createSignal<ListView | undefined>(props.view);
  const [row, setRow] = createSignal(props.view ? 0 : props.selected);
  const [entry, setEntry] = createSignal(props.view ? props.selected : (props.sandboxEntry ?? 0));
  const [sbx, setSbx] = createSignal<SandboxInfo[] | undefined>(props.sandboxEntry !== undefined ? [] : undefined);
  const inSandboxes = () => sbx() !== undefined;
  const [help, setHelp] = createSignal(false);
  let scroll: ScrollBoxRenderable | undefined;
  const scrollRef = (el: ScrollBoxRenderable) => (scroll = el);
  let pendingD = 0;
  let pendingG = 0;

  const entries = (): string[] => {
    const v = view();
    const s = state();
    return v && s ? listEntries(s.lists, v) : [];
  };
  const configEntries = (): string[] => {
    const v = view();
    if (v?.scope === 'env') return state()?.lists.envConfig ?? [];
    if (v?.scope === 'path') return state()?.lists.pathConfig[v.kind] ?? [];
    return v?.scope === 'global' ? (state()?.lists.config[v.kind as 'allow' | 'deny'] ?? []) : [];
  };
  const length = () => {
    const all = sbx();
    if (all) return all.length;
    return view() ? entries().length : (state()?.rows.length ?? 0);
  };
  const move = (delta: number) => {
    const max = Math.max(0, length() - 1);
    const next = Math.max(0, Math.min(max, (view() || inSandboxes() ? entry() : row()) + delta));
    if (view() || inSandboxes()) setEntry(next);
    else setRow(next);
    // Sandbox entries are two lines tall.
    scroll?.scrollTo(Math.max(0, inSandboxes() ? next * 2 - 4 : next - 5));
  };
  const loadSandboxes = async () => {
    try {
      const reply = await app.rpc().sandboxes({ sessionID: props.sessionID, directory: app.directory() });
      const { sandboxes } = sandboxReply(reply);
      setSbx(sandboxes ?? []);
      setEntry((now) => Math.max(0, Math.min(now, (sandboxes?.length ?? 1) - 1)));
    } catch (error) {
      context.ui.toast.show({
        variant: 'error',
        title: 'Sandbox',
        message: `Couldn't list the sandboxes: ${(error as Error)?.message ?? error}`,
      });
    }
  };
  if (props.sandboxEntry !== undefined) void loadSandboxes();
  const change = (step: -1 | 1) => {
    const setting = state()?.rows[row()];
    if (!setting) return;
    if (setting.key === 'openState') return step === 1 ? void app.openFolder('state') : undefined;
    if (setting.key === 'copyCommand') return step === 1 ? void copyCommand(app, state()) : undefined;
    if (setting.key === 'removeFiles')
      return step === 1 ? void removeFiles(app, props.sessionID, state(), row()) : undefined;
    if (setting.key === 'sandboxes') {
      if (step !== 1) return;
      setSbx([]);
      setEntry(0);
      scroll?.scrollTo(0);
      return void loadSandboxes();
    }
    const list = listKey(setting.key);
    if (list) return step === 1 ? openList(list) : undefined;
    void call('setSetting', props.sessionID, { key: setting.key, step });
  };
  const openList = (list: ListView) => {
    setView(list);
    setEntry(0);
    scroll?.scrollTo(0);
  };
  const back = () => {
    if (inSandboxes()) {
      setSbx(undefined);
      scroll?.scrollTo(Math.max(0, row() - 5));
      return;
    }
    setView(undefined);
    scroll?.scrollTo(Math.max(0, row() - 5));
  };
  const toggle = () => void call('toggle', props.sessionID, {});

  /** `e` on the "Forward ENV variables" row: the list of the mode that is on. Nothing while it is off. */
  const editEnvList = () => {
    const setting = state()?.rows[row()];
    const mode = state()?.settings.forwardEnvMode;
    if (setting?.key !== 'forwardEnvMode' || (mode !== 'allow' && mode !== 'deny')) return false;
    openList({ scope: 'env', kind: mode });
  };

  /** `o` on the "Settings location" row: the project's `.opencode-sandbox` folder in the file manager. */
  const openTracked = () => {
    const setting = state()?.rows[row()];
    if (setting?.key !== 'storage') return false;
    const tracked = state()?.tracked;
    if (!tracked?.exists) {
      context.ui.toast.show({
        variant: 'info',
        title: 'Sandbox',
        message: 'There is no .opencode-sandbox folder yet: switch to project-tracked to make it.',
      });
      return;
    }
    void app.openFolder('tracked', props.sessionID);
  };

  const add = async () => {
    const list = view();
    if (!list) return;
    const pattern = await promptPattern(app, list, `Add to ${listTitle(list).toLowerCase()}`, list0(list));
    if (pattern) await call('listAdd', props.sessionID, { ...list, pattern });
    app.open(props.sessionID, list, pattern ? entries().length : 0);
  };
  const edit = async () => {
    const current = entries()[entry()];
    const list = view();
    if (current === undefined || !list) return;
    const index = entry();
    const pattern = await promptPattern(app, list, 'Edit entry', current);
    if (pattern) await call('listEdit', props.sessionID, { ...list, index, pattern });
    app.open(props.sessionID, list, index);
  };
  const remove = () => {
    if (inSandboxes()) return void wipeSandbox(app, props.sessionID, sbx()?.[entry()], entry(), row());
    const list = view();
    if (!list || entries()[entry()] === undefined) return;
    void call('listRemove', props.sessionID, { ...list, index: entry() }).then(() => move(0));
  };
  const promote = () => {
    const list = view();
    if (list?.scope !== 'project' || entries()[entry()] === undefined) return false;
    void call('listPromote', props.sessionID, { kind: list.kind, index: entry() }).then(() => move(0));
  };

  ctx.keymap.layer(() => ({
    mode: 'global',
    priority: 10,
    commands: [
      { bind: 'j', run: () => move(1) },
      { bind: 'k', run: () => move(-1) },
      { bind: 'down', run: () => move(1) },
      { bind: 'up', run: () => move(-1) },
      {
        bind: 'g',
        run: () => {
          const now = Date.now();
          if (now - pendingG < DOUBLE_TAP_MS) move(-100000);
          pendingG = now;
        },
      },
      {
        bind: '?',
        run: () => {
          setHelp((on) => !on);
        },
      },
      { bind: 'shift+g', run: () => move(100000) },
      { bind: 'home', run: () => move(-100000) },
      { bind: 'end', run: () => move(100000) },
      { bind: 'h', run: () => (view() || inSandboxes() ? back() : change(-1)) },
      { bind: 'left', run: () => (view() || inSandboxes() ? back() : change(-1)) },
      { bind: 'l', run: () => (view() || inSandboxes() ? false : change(1)) },
      { bind: 'right', run: () => (view() || inSandboxes() ? false : change(1)) },
      { bind: 'space', run: () => (view() || inSandboxes() ? false : change(1)) },
      { bind: 'return', run: () => (view() ? void edit() : inSandboxes() ? false : change(1)) },
      { bind: 'e', run: () => (view() ? void edit() : editEnvList()) },
      { bind: 'o', run: () => (view() || inSandboxes() ? false : openTracked()) },
      { bind: 'r', run: () => (inSandboxes() ? void loadSandboxes() : false) },
      { bind: 'a', run: () => (view() ? void add() : false) },
      { bind: 'p', run: () => (view() ? promote() : false) },
      {
        bind: 'd',
        run: () => {
          if (!view() && !inSandboxes()) return false;
          const now = Date.now();
          if (now - pendingD < DOUBLE_TAP_MS) {
            pendingD = 0;
            remove();
          } else pendingD = now;
        },
      },
      { bind: '-', run: toggle },
    ],
  }));

  const on = () => state()?.enabled ?? false;
  const hint = () => {
    if (inSandboxes())
      return help()
        ? 'j/k move · gg/G top/bottom · dd wipe an inactive sandbox · r refresh · h back · esc close'
        : 'j/k · dd wipe · r refresh · h back · ? help';
    if (help()) {
      return view()
        ? 'j/k move · gg/G top/bottom · e/enter edit · a add · dd remove · p promote to global (project lists) · h back · esc close'
        : 'j/k move · gg/G top/bottom · h/l change · space/enter change or open list · e edit the ENV list · o open the project folder · - power · esc close';
    }
    return view()
      ? 'j/k · e edit · a add · dd remove · h back · ? help'
      : 'j/k · h/l change · enter open · - power · ? help';
  };

  const heading = () => {
    const list = view();
    return list ? ` · ${listTitle(list)}` : inSandboxes() ? ' · All sandboxes' : '';
  };

  return (
    <box flexDirection="column" paddingLeft={2} paddingRight={2} height={height()}>
      <box flexDirection="row" flexShrink={0} gap={1}>
        <text fg={state()?.failed ? COLOR.love : on() ? COLOR.foam : COLOR.muted} attributes={TextAttributes.BOLD}>
          {`${on() ? ICON.cube : ICON.cubeOff} Sandbox${heading()}`}
        </text>
        <text fg={COLOR.muted}>{state()?.directory ?? ''}</text>
      </box>
      <box height={1} flexShrink={0} border={['top']} borderColor={COLOR.muted} />
      <Show
        when={view()}
        fallback={
          inSandboxes() ? (
            <SandboxesView items={() => sbx() ?? []} entry={entry} setEntry={setEntry} scrollRef={scrollRef} />
          ) : (
            <SettingsView
              state={state}
              row={row}
              pick={(index) => {
                setRow(index);
                change(1);
              }}
              scrollRef={scrollRef}
            />
          )
        }
      >
        {(list) => (
          <ListEditor
            view={list}
            entries={entries}
            configEntries={configEntries}
            entry={entry}
            setEntry={setEntry}
            scrollRef={scrollRef}
          />
        )}
      </Show>
      <box height={1} flexShrink={0} border={['top']} borderColor={COLOR.muted} marginTop={1} />
      <box flexDirection="row" flexShrink={0} justifyContent="space-between">
        <text fg={COLOR.muted} wrapMode="word" flexShrink={1}>
          {hint()}
        </text>
        <text fg={state()?.failed ? COLOR.love : on() ? COLOR.foam : COLOR.muted} flexShrink={0} onMouseUp={toggle}>
          {`${ICON.power} ${on() ? 'ON' : 'OFF'} (-)`}
        </text>
      </box>
    </box>
  );
};
