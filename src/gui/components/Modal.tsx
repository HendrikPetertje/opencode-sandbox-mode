import { createEffect, createSignal, Show, on as track } from 'solid-js';
import { isValidEnvPattern, isValidPathEntry, type PathKind } from '../../shared/env.ts';
import { isValid } from '../../shared/patterns.ts';
import { type SandboxInfo, sandboxReply } from '../../shared/payload.ts';
import { errorText, type ListView, list0, listEntries, listKey, listTitle } from '../../shared/view.ts';
import type { Ctx } from '../declarations.ts';
import type { Session, State } from '../state.ts';
import { HEIGHT } from '../theme.ts';
import { installKeys } from './keys.ts';
import { ListEditor } from './ListEditor.tsx';
import { SandboxesView } from './SandboxesView.tsx';
import { SettingsView } from './SettingsView.tsx';

type MenuEntry = Parameters<Ctx['ui']['Menu']>[0]['items'][number];

export const Modal = (props: { app: State; session: Session; close: () => void }) => {
  const { ctx, store, key, rpc, call, toast } = props.app;
  const ui = ctx.ui;
  const state = () => store.states[key(props.session)];
  const [view, setView] = createSignal<ListView | undefined>();
  const [sbx, setSbx] = createSignal<SandboxInfo[] | undefined>();
  const [row, setRow] = createSignal(0);
  const [entry, setEntry] = createSignal(0);
  const inSandboxes = () => sbx() !== undefined;
  const on = () => state()?.enabled ?? false;
  let body: HTMLDivElement | undefined;
  // Keys are ignored while a sub-dialog (prompt, confirm) is open on top of this one.
  let subOpen = 0;
  const sub = async <T,>(work: () => Promise<T>): Promise<T> => {
    subOpen++;
    try {
      return await work();
    } finally {
      subOpen--;
    }
  };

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
  const selection = () => (view() || inSandboxes() ? entry() : row());

  createEffect(
    track(selection, () =>
      queueMicrotask(() => body?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })),
    ),
  );

  const move = (delta: number) => {
    const next = Math.max(0, Math.min(Math.max(0, length() - 1), selection() + delta));
    if (view() || inSandboxes()) setEntry(next);
    else setRow(next);
  };
  const loadSandboxes = async () => {
    try {
      const reply = await rpc().sandboxes({ sessionID: props.session?.id, directory: props.session?.directory });
      const { sandboxes } = sandboxReply(reply);
      setSbx(sandboxes ?? []);
      setEntry((now) => Math.max(0, Math.min(now, (sandboxes?.length ?? 1) - 1)));
    } catch (error) {
      toast(`Couldn't list the sandboxes: ${errorText(error)}`, 'error');
    }
  };
  const openList = (list: ListView) => {
    setView(list);
    setEntry(0);
  };
  const back = () => {
    setSbx(undefined);
    setView(undefined);
  };
  const toggle = () => void call('toggle', props.session, {});

  const reveal = async (path: string | undefined) => {
    if (!path) return;
    if (ctx.desktop && (await ctx.desktop.reveal(path))) return;
    await ctx.system.copy(path);
    toast(`Copied the path: ${path}`);
  };
  const copyCommand = async () => {
    if (!on())
      return toast(
        `Turn the sandbox on first: ${state()?.command?.name ?? 'oc-sandbox'} only works while it is on for this project.`,
      );
    const prefix = state()?.command?.prefix;
    if (!prefix) return;
    await ctx.system.copy(prefix);
    toast(`Copied: ${prefix.trim()}`, 'success');
  };

  const change = (step: -1 | 1) => {
    const setting = state()?.rows[row()];
    if (!setting) return;
    if (setting.key === 'openState') return step === 1 ? void reveal(state()?.stateDir) : undefined;
    if (setting.key === 'copyCommand') return step === 1 ? void copyCommand() : undefined;
    if (setting.key === 'removeFiles') return step === 1 ? void removeFiles() : undefined;
    if (setting.key === 'sandboxes') {
      if (step !== 1) return;
      setSbx([]);
      setEntry(0);
      return void loadSandboxes();
    }
    const list = listKey(setting.key);
    if (list) return step === 1 ? openList(list) : undefined;
    void call('setSetting', props.session, { key: setting.key, step });
  };

  const editEnvList = () => {
    const setting = state()?.rows[row()];
    const mode = state()?.settings.forwardEnvMode;
    if (setting?.key !== 'forwardEnvMode' || (mode !== 'allow' && mode !== 'deny')) return false;
    openList({ scope: 'env', kind: mode });
  };
  const openTracked = () => {
    if (state()?.rows[row()]?.key !== 'storage') return false;
    const tracked = state()?.tracked;
    if (!tracked?.exists)
      return toast('There is no .opencode-sandbox folder yet: switch to project-tracked to make it.');
    void reveal(tracked.dir);
  };

  const wipe = async () => {
    const item = sbx()?.[entry()];
    if (!item) return;
    if (item.live)
      return toast(
        item.here
          ? 'The sandbox is on for this project. Turn it off first.'
          : 'The sandbox is on in another OpenCode. Turn it off there first.',
      );
    const target = item.directory ?? `(unknown project) ${item.hash}`;
    const confirmed = await sub(() =>
      ctx.dialogs.confirm({
        title: 'Wipe this sandbox?',
        description: [
          `${target}.`,
          item.directory && !item.exists ? 'The project folder no longer exists.' : '',
          `This deletes its sandbox home folder and its saved settings and allow/block lists (${item.allow} allow, ${item.deny} block).`,
          item.exists
            ? 'Cancel first if you want to keep white-listed or black-listed hosts: open that project and move them to the global lists (press p in its list).'
            : 'The white-listed and black-listed hosts of this project are lost with it.',
          "The project itself is not touched. This can't be undone.",
        ]
          .filter(Boolean)
          .join(' '),
        confirm: 'Wipe',
        cancel: 'Cancel',
        danger: true,
      }),
    );
    if (!confirmed) return;
    try {
      const reply = await rpc().removeSandbox({
        sessionID: props.session?.id,
        directory: props.session?.directory,
        hash: item.hash,
      });
      const { sandboxes, removed, reason } = sandboxReply(reply);
      if (sandboxes) setSbx(sandboxes);
      setEntry((now) => Math.min(now, Math.max(0, (sandboxes?.length ?? 1) - 1)));
      removed ? toast('Wiped the sandbox.', 'success') : toast(String(reason ?? 'Nothing was removed.'));
    } catch (error) {
      toast(`Couldn't wipe it: ${errorText(error)}`, 'error');
    }
  };

  const removeFiles = async () => {
    const current = state();
    if (!current || current.enabled) return;
    const files = current.files;
    if (!files?.exists) return toast('The sandbox left no files for this project.');
    const confirmed = await sub(() =>
      ctx.dialogs.confirm({
        title: 'Remove sandbox files for this project?',
        description: `${current.directory}. This deletes the sandbox home folder (${files.home}) and this project's saved settings and allow/block lists (${current.lists.project.allow.length} allow, ${current.lists.project.deny.length} block). Cancel first if you want to keep any white-listed or black-listed hosts: move them to the global lists (open the project list and press p). The project itself is not touched. This can't be undone.`,
        confirm: 'Remove',
        cancel: 'Cancel',
        danger: true,
      }),
    );
    if (!confirmed) return;
    const reply = await call('removeFiles', props.session, {});
    const { removed, reason } = sandboxReply(reply);
    removed
      ? toast('Removed the sandbox files for this project.', 'success')
      : toast(String(reason ?? 'Nothing was removed.'));
  };

  const promptPattern = async (list: ListView, title: string, value: string) => {
    const env = list.scope === 'env';
    const path = list.scope === 'path';
    const result = await sub(() =>
      ctx.dialogs.prompt({
        title,
        description: path
          ? list.kind === 'drop'
            ? 'A pattern for entries of your own PATH to remove; * matches anything and ~ is your real home, for example ~/.asdf/*'
            : 'An entry for PATH: ~/… is the sandbox home (~/.asdf/shims) and ./… is the project (./node_modules/.bin). No absolute paths, no ..'
          : env
            ? 'An environment variable name; * is allowed at the start or the end, for example AWS_* or *_TOKEN'
            : 'A regex tested against host:port, for example ^registry\\.npmjs\\.org:443$ or \\.example\\.com:443$',
        placeholder: path
          ? list.kind === 'drop'
            ? '~/.asdf/*'
            : '~/.asdf/shims'
          : env
            ? 'AWS_*'
            : '^www\\.example\\.com:443$',
        value,
      }),
    );
    const pattern = result?.trim();
    const valid = (text: string) =>
      path ? isValidPathEntry(list.kind as PathKind, text) : env ? isValidEnvPattern(text) : isValid(text);
    if (pattern && !valid(pattern)) {
      toast(
        path
          ? `Not a valid PATH entry: ${pattern}`
          : env
            ? `Not a valid variable name: ${pattern}`
            : `Not a valid regex: ${pattern}`,
        'error',
      );
    }
    return { list, index: entry(), pattern: pattern && valid(pattern) ? pattern : undefined };
  };
  const add = async () => {
    const target = view();
    if (!target) return;
    const { list, pattern } = await promptPattern(target, `Add to ${listTitle(target).toLowerCase()}`, list0(target));
    if (pattern) {
      await call('listAdd', props.session, { ...list, pattern });
      setEntry(Math.max(0, entries().length - 1));
    }
  };
  const edit = async () => {
    const current = entries()[entry()];
    const target = view();
    if (current === undefined || !target) return;
    const { list, index, pattern } = await promptPattern(target, 'Edit entry', current);
    if (pattern) await call('listEdit', props.session, { ...list, index, pattern });
  };
  const remove = () => {
    if (inSandboxes()) return void wipe();
    const list = view();
    if (!list || entries()[entry()] === undefined) return;
    void call('listRemove', props.session, { ...list, index: entry() }).then(() => move(0));
  };
  const promote = () => {
    const list = view();
    if (list?.scope !== 'project' || entries()[entry()] === undefined) return false;
    void call('listPromote', props.session, { kind: list.kind, index: entry() }).then(() => move(0));
  };

  installKeys({
    subOpen: () => subOpen > 0,
    inList: () => !!view(),
    inSandboxes,
    move,
    back,
    change,
    edit,
    add,
    remove,
    promote,
    editEnvList,
    openTracked,
    loadSandboxes,
    toggle,
  });

  const title = () => {
    const list = view();
    return `Sandbox${list ? ` · ${listTitle(list)}` : inSandboxes() ? ' · All sandboxes' : ''}`;
  };
  const sublist = () => !!view() || inSandboxes();
  const heading = () => {
    const list = view();
    return list ? listTitle(list) : 'All sandboxes';
  };
  const backend = () => state()?.backend;
  const items = (): MenuEntry[] => [
    { label: 'Close', keys: ['esc'], onSelect: () => props.close() },
    { label: 'Back', keys: ['backspace'], disabled: !sublist(), onSelect: back },
    { label: 'Add entry', keys: ['a'], disabled: !view(), onSelect: () => void add() },
    { label: 'Edit entry', keys: ['e'], disabled: !view(), onSelect: () => void edit() },
    { label: 'Remove / wipe', keys: ['d', 'd'], disabled: !sublist(), onSelect: remove },
    {
      label: 'Promote to global list',
      keys: ['p'],
      disabled: view()?.scope !== 'project',
      onSelect: () => void promote(),
    },
    { label: 'Refresh sandboxes', keys: ['r'], disabled: !inSandboxes(), onSelect: () => void loadSandboxes() },
    { label: 'Edit ENV list', keys: ['e'], disabled: sublist(), onSelect: () => void editEnvList() },
    { label: 'Open .opencode-sandbox', keys: ['o'], disabled: sublist(), onSelect: () => void openTracked() },
    { label: 'Sandbox on/off', keys: ['-'], onSelect: toggle },
    { type: 'separator' },
    { label: 'Move down / up', keys: ['j', 'k'], disabled: true, onSelect: () => {} },
    { label: 'Top / bottom', keys: ['g', 'g', 'G'], disabled: true, onSelect: () => {} },
    { label: 'Change value / open', keys: ['h', 'l', 'space', 'enter'], disabled: true, onSelect: () => {} },
  ];

  return (
    <ui.Dialog
      size="x-large"
      title={title()}
      description={`${state()?.directory ?? ''}${backend() ? ` · ${backend()}` : ''}${state()?.failed ? ' · failed to start' : ''}`}
      footer={
        <div
          style={{
            display: 'flex',
            gap: '8px',
            'justify-content': 'flex-end',
            'align-items': 'center',
            width: '100%',
          }}
        >
          <Show when={view()}>
            <ui.Button variant="ghost" size="normal" onClick={() => void add()}>
              add (a)
            </ui.Button>
          </Show>
          <ui.Menu label="more" trigger="button" icon="menu" placement="top-end" items={items()} />
          <ui.Button
            variant={on() ? 'contrast' : 'ghost'}
            size="normal"
            onClick={toggle}
          >{`${on() ? 'ON' : 'OFF'} (-)`}</ui.Button>
        </div>
      }
    >
      <div
        ref={(el) => (body = el)}
        style={{ display: 'flex', 'flex-direction': 'column', height: HEIGHT, overflow: 'hidden', outline: 'none' }}
      >
        <Show when={sublist()}>
          <div
            style={{
              display: 'flex',
              'align-items': 'center',
              gap: '8px',
              'flex-shrink': 0,
              'margin-bottom': '8px',
            }}
          >
            <ui.Tooltip value="Back" keys={['backspace']}>
              <ui.IconButton icon="arrow-left" label="Back" variant="ghost" size="small" onClick={back} />
            </ui.Tooltip>
            <b>{heading()}</b>
          </div>
        </Show>
        <Show
          when={view()}
          fallback={
            inSandboxes() ? (
              <SandboxesView sandboxes={sbx} entry={entry} setEntry={setEntry} />
            ) : (
              <SettingsView app={props.app} session={props.session} row={row} setRow={setRow} change={change} />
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
              edit={edit}
            />
          )}
        </Show>
      </div>
    </ui.Dialog>
  );
};
