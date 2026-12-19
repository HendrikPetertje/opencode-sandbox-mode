import ui from '@opencode/ui';
import { isValidEnvPattern, isValidPathEntry, type PathKind } from '../shared/env.ts';
import type { ProjectSettings, SettingRow } from '../shared/options.ts';
import { isValid } from '../shared/patterns.ts';
import { type SandboxInfo, sandboxReply } from '../shared/payload.ts';
import { type ListView, list0, listEntries, listKey, listTitle } from '../shared/view.ts';
import { createConfigFile } from './config-file.ts';
import { baseName, shortPath } from './projects.ts';
import { type App, RPC_ID } from './state.ts';
import { heading, type RowSpec, table } from './table.ts';
import { TONE, VALUE_COLOR } from './theme.ts';

export const DIALOG_ID = 'settings';

/** Which screen the dialog shows: the settings, one allow/block list, or every sandbox on the machine. */
interface Screen {
  view?: ListView;
  sandboxes?: SandboxInfo[];
}

/** The settings texts were written for the terminal's keys ("Press e to edit"); the desktop has rows to press. */
const plain = (description: string) =>
  description
    .replace(/\s*Press [a-z] to [^.]*\./g, '')
    .replace(/^Enter copies the command prefix\.\s*/, '')
    .trim();

const statusOf = (item: SandboxInfo) => {
  const parts = [
    item.here
      ? 'on in this OpenCode'
      : item.elsewhere
        ? 'on in another OpenCode'
        : item.enabled
          ? 'on, but no OpenCode is running it'
          : 'off',
  ];
  if (item.directory && !item.exists) parts.push('project folder is gone');
  if (!item.directory) parts.push('only a leftover home folder');
  if (item.current) parts.push('this project');
  parts.push(`${item.allow} allow, ${item.deny} block`);
  return parts.join(' · ');
};

/** The settings dialog: the settings table, an allow/block list, or the all-sandboxes view; on the start screen with a project picker. */
export function createModal(app: App) {
  const Dialog = app.ctx.GetService('Dialog');
  const Menu = app.ctx.GetService('Menu');
  const System = app.ctx.GetService('System');
  const screen: Screen = {};
  let tick = 0;
  const touch = () => {
    tick++;
    app.redraw();
  };

  const target = () => app.current();
  const state = () => app.state(target());
  const on = () => state()?.enabled ?? false;

  /** Host dialogs (prompt, confirm) may close this one: bring it back, with the screen it had, unless a question took over. */
  const over = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } finally {
      if (!Dialog.IsOpen(DIALOG_ID) && !Dialog.IsOpen('ask')) Dialog.Open(DIALOG_ID);
    }
  };
  const configFile = createConfigFile(app.ctx, RPC_ID, over);
  const menu = async (anchorKey: string, items: MenuEntry[]) =>
    Menu.OpenAsync({ anchorKey, side: 'bottom', align: 'end', items });

  const open = () => {
    screen.view = undefined;
    screen.sandboxes = undefined;
    void app.refresh(target());
    Dialog.Open(DIALOG_ID);
    touch();
  };
  const back = () => {
    screen.view = undefined;
    screen.sandboxes = undefined;
    touch();
  };
  const toggle = () => void app.call('toggle', target(), {});

  const reveal = (path: string | undefined) => {
    if (!path) return;
    System.Reveal(path);
  };
  const copyCommand = () => {
    if (!on()) {
      return app.toast(
        `Turn the sandbox on first: ${state()?.command?.name ?? 'oc-sandbox'} only works while it is on for this project.`,
      );
    }
    const prefix = state()?.command?.prefix;
    if (!prefix) return;
    System.CopyText(prefix);
    app.toast(`Copied: ${prefix.trim()}`, 'success');
  };

  const loadSandboxes = async () => {
    const reply = await app.call('sandboxes', target(), {});
    screen.sandboxes = sandboxReply(reply).sandboxes ?? [];
    touch();
  };
  const openSandboxes = () => {
    screen.sandboxes = [];
    touch();
    void loadSandboxes();
  };
  const wipe = async (item: SandboxInfo) => {
    if (item.live) {
      return app.toast(
        item.here
          ? 'The sandbox is on for this project. Turn it off first.'
          : 'The sandbox is on in another OpenCode. Turn it off there first.',
      );
    }
    const name = item.directory ?? `(unknown project) ${item.hash}`;
    const confirmed = await over(() =>
      Dialog.ConfirmAsync({
        title: 'Wipe this sandbox?',
        body: [
          `${name}.`,
          item.directory && !item.exists ? 'The project folder no longer exists.' : '',
          `This deletes its sandbox home folder and its saved settings and allow/block lists (${item.allow} allow, ${item.deny} block).`,
          item.exists
            ? 'Cancel first if you want to keep white-listed or black-listed hosts: open that project and move them to the global lists.'
            : 'The white-listed and black-listed hosts of this project are lost with it.',
          "The project itself is not touched. This can't be undone.",
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: 'Wipe',
        destructive: true,
      }),
    );
    if (!confirmed) return;
    const { sandboxes, removed, reason } = sandboxReply(await app.call('removeSandbox', target(), { hash: item.hash }));
    if (sandboxes) screen.sandboxes = sandboxes;
    touch();
    if (removed) app.toast('Wiped the sandbox.', 'success');
    else app.toast(reason ?? 'Nothing was removed.');
  };
  const removeFiles = async () => {
    const current = state();
    if (!current || current.enabled) return;
    const files = current.files;
    if (!files?.exists) return app.toast('The sandbox left no files for this project.');
    const confirmed = await over(() =>
      Dialog.ConfirmAsync({
        title: 'Remove sandbox files for this project?',
        body: `${current.directory}. This deletes the sandbox home folder (${files.home}) and this project's saved settings and allow/block lists (${current.lists.project.allow.length} allow, ${current.lists.project.deny.length} block). Cancel first if you want to keep any white-listed or black-listed hosts: move them to the global lists (open the project list and pick a host). The project itself is not touched. This can't be undone.`,
        confirmLabel: 'Remove',
        destructive: true,
      }),
    );
    if (!confirmed) return;
    const { removed, reason } = sandboxReply(await app.call('removeFiles', target(), {}));
    if (removed) app.toast('Removed the sandbox files for this project.', 'success');
    else app.toast(reason ?? 'Nothing was removed.');
  };

  const promptPattern = async (list: ListView, title: string, initial: string) => {
    const env = list.scope === 'env';
    const path = list.scope === 'path';
    const result = await over(() =>
      Dialog.PromptAsync({
        title,
        body: path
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
        initial,
      }),
    );
    const pattern = result?.trim();
    if (!pattern) return undefined;
    const valid = path
      ? isValidPathEntry(list.kind as PathKind, pattern)
      : env
        ? isValidEnvPattern(pattern)
        : isValid(pattern);
    if (valid) return pattern;
    app.toast(
      path
        ? `Not a valid PATH entry: ${pattern}`
        : env
          ? `Not a valid variable name: ${pattern}`
          : `Not a valid regex: ${pattern}`,
      'error',
    );
    return undefined;
  };
  const add = async () => {
    const list = screen.view;
    if (!list) return;
    const pattern = await promptPattern(list, `Add to ${listTitle(list).toLowerCase()}`, list0(list));
    if (pattern) await app.call('listAdd', target(), { ...list, pattern });
  };
  const entryMenu = async (list: ListView, index: number, pattern: string) => {
    const picked = await menu(`sb-entry-${index}`, [
      { id: 'edit', title: 'Edit' },
      { id: 'remove', title: 'Remove' },
      ...(list.scope === 'project' ? [{ id: 'promote', title: 'Move to the global list' }] : []),
    ]);
    if (picked === 'edit') {
      const next = await promptPattern(list, 'Edit entry', pattern);
      if (next) await app.call('listEdit', target(), { ...list, index, pattern: next });
    } else if (picked === 'remove') await app.call('listRemove', target(), { ...list, index });
    else if (picked === 'promote') await app.call('listPromote', target(), { kind: list.kind, index });
  };

  const pickProject = async () => {
    const projects = app.recent();
    const current = app.project();
    const home = state()?.home;
    const picked = await menu(
      'sb-project',
      projects.map((p) => ({
        id: p.directory,
        title: `${baseName(p.directory)}  ·  ${shortPath(p.directory, home)}`,
        checked: p.directory === current,
      })),
    );
    if (picked) {
      app.setProject(picked);
      void app.refresh(target());
    }
  };

  const activate = (setting: SettingRow) => {
    const key = setting.key;
    if (key === 'openState') return reveal(state()?.stateDir);
    if (key === 'copyCommand') return copyCommand();
    if (key === 'removeFiles') return void removeFiles();
    if (key === 'sandboxes') return openSandboxes();
    const list = listKey(key);
    if (list) {
      screen.view = list;
      return touch();
    }
    if (key === 'localhost' && state()?.linkedNetwork) return;
    void app.call('setSetting', target(), { key, step: 1 });
  };

  const valueText = (setting: SettingRow) => {
    const s = state();
    if (setting.key === 'openState') return s?.stateDirLabel ?? s?.stateDir ?? '';
    if (setting.key === 'copyCommand') return s?.command?.placeholder ?? '';
    if (setting.key === 'removeFiles') return on() ? 'disabled' : s?.files?.exists ? 'REMOVE' : 'nothing to remove';
    if (setting.key === 'sandboxes') {
      const count = s?.sandboxCount ?? 0;
      return `${count} ${count === 1 ? 'entry' : 'entries'} ›`;
    }
    const list = listKey(setting.key);
    if (list && s) {
      const count = listEntries(s.lists, list).length;
      const extra =
        list.scope === 'global'
          ? s.lists.config[list.kind as 'allow' | 'deny'].length
          : list.scope === 'path'
            ? (s.lists.pathConfig[list.kind]?.length ?? 0)
            : 0;
      return `${count} ${count === 1 ? 'entry' : 'entries'}${extra ? ` + ${extra} from config` : ''} ›`;
    }
    const value = s?.settings[setting.key as keyof ProjectSettings];
    if (setting.key === 'forwardEnvMode') {
      const names = s?.lists.env[value === 'deny' ? 'deny' : 'allow'].length ?? 0;
      return value === 'allow' ? `on: whitelist (${names})` : value === 'deny' ? `on: blacklist (${names})` : 'off';
    }
    if (setting.key === 'storage') return value === 'project' ? 'project-tracked' : 'local';
    if (setting.key === 'networkOut' && value === 'ask' && s?.askSupported === false)
      return 'ask (needs python3 or node; acts as closed)';
    if (setting.key === 'localhost' && s?.linkedNetwork) return 'n/a on Linux';
    return typeof value === 'boolean' ? (value ? 'ON' : 'OFF') : String(value);
  };
  const valueColor = (setting: SettingRow): SemanticToken | undefined => {
    const s = state();
    if (setting.key === 'removeFiles') return !on() && s?.files?.exists ? TONE.love : TONE.muted;
    if (
      setting.key === 'openState' ||
      setting.key === 'sandboxes' ||
      setting.key === 'copyCommand' ||
      listKey(setting.key)
    )
      return TONE.iris;
    if (setting.key === 'localhost' && s?.linkedNetwork) return TONE.muted;
    const value = s?.settings[setting.key as keyof ProjectSettings];
    if (typeof value === 'boolean') return value ? TONE.foam : TONE.muted;
    return VALUE_COLOR[String(value)] ?? TONE.gold;
  };
  const describe = (setting: SettingRow) => {
    const s = state();
    if (setting.key === 'removeFiles' && on()) return 'This option is disabled while the sandbox is enabled';
    if (setting.key === 'copyCommand') return s?.command?.guide ?? plain(setting.description);
    const parts = [plain(setting.description)];
    if (setting.key === 'storage' && s?.tracked?.error)
      parts.push(`The settings file can't be used, so the last good settings stay in force: ${s.tracked.error}`);
    if (setting.key === 'localhost' && s?.linkedNetwork)
      parts.push(
        "On Linux, network in and out change together: the sandbox gets its own network, which either lets traffic through both ways (open) or not at all (ask, closed). Localhost is the sandbox's own, not this machine's.",
      );
    return parts.join(' ');
  };

  const settingRows = (): RowSpec[] => {
    const s = state();
    const rows: RowSpec[] = [];
    for (const setting of s?.rows ?? []) {
      const list = listKey(setting.key);
      const action =
        setting.key === 'openState' || setting.key === 'sandboxes' || setting.key === 'copyCommand' || list;
      rows.push({
        key: `setting-${setting.key}`,
        title: setting.label,
        titleColor: setting.key === 'removeFiles' ? (on() ? TONE.muted : TONE.love) : action ? TONE.iris : undefined,
        description: describe(setting),
        value: valueText(setting),
        valueColor:
          on() || setting.key === 'removeFiles' || setting.key === 'sandboxes' ? valueColor(setting) : TONE.muted,
        onPress: () => activate(setting),
      });
      const mode = s?.settings.forwardEnvMode;
      if (setting.key === 'forwardEnvMode' && (mode === 'allow' || mode === 'deny')) {
        rows.push({
          key: 'edit-env-list',
          title: `Edit the ENV ${mode === 'allow' ? 'whitelist' : 'blacklist'}`,
          titleColor: TONE.iris,
          description: 'Names or patterns such as AWS_* or *_TOKEN',
          value: `${s?.lists.env[mode].length ?? 0} ›`,
          valueColor: TONE.iris,
          onPress: () => {
            screen.view = { scope: 'env', kind: mode };
            touch();
          },
        });
      }
      if (setting.key === 'storage' && s?.settings.storage === 'project') {
        rows.push({
          key: 'open-tracked',
          title: 'Open .opencode-sandbox',
          titleColor: TONE.iris,
          description: s.tracked?.exists ? s.tracked.dir : 'There is no .opencode-sandbox folder yet',
          onPress: () => {
            if (s.tracked?.exists) reveal(s.tracked.dir);
            else app.toast('There is no .opencode-sandbox folder yet: switch to project-tracked to make it.');
          },
        });
      }
    }
    return rows;
  };

  const projectRow = (): RowSpec => {
    const directory = app.project();
    return {
      key: 'sb-project',
      title: 'Project',
      description: directory
        ? shortPath(directory, state()?.home)
        : 'No recent projects: the folder OpenCode runs in is used',
      value: directory ? baseName(directory) : undefined,
      valueColor: TONE.iris,
      onPress: directory ? () => void pickProject() : undefined,
      trailing: [ui.text('›', { color: TONE.iris })],
    };
  };

  const listBody = (list: ListView): UiNode[] => {
    const s = state();
    const entries = s ? listEntries(s.lists, list) : [];
    const config =
      list.scope === 'env'
        ? (s?.lists.envConfig ?? [])
        : list.scope === 'path'
          ? (s?.lists.pathConfig[list.kind] ?? [])
          : list.scope === 'global'
            ? (s?.lists.config[list.kind as 'allow' | 'deny'] ?? [])
            : [];
    const color = list.kind === 'allow' ? TONE.foam : list.kind === 'deny' ? TONE.love : TONE.iris;
    return [
      entries.length === 0
        ? ui.text('No entries. Use Add entry below.', { color: TONE.muted })
        : table(
            entries.map((pattern, index) => ({
              key: `sb-entry-${index}`,
              title: pattern,
              titleColor: color,
              mono: true,
              onPress: () => void entryMenu(list, index, pattern),
            })),
          ),
      ...(config.length > 0
        ? [
            ui.text('From opencode.jsonc (edit them there):', { color: TONE.muted, size: 12 }),
            ...config.map((pattern) =>
              ui.text(pattern, { mono: true, color: TONE.muted, size: 12, wrap: true, w: 'full' }),
            ),
          ]
        : []),
    ];
  };

  const sandboxesBody = (all: SandboxInfo[]): UiNode[] => [
    all.length === 0
      ? ui.text('No sandboxes yet.', { color: TONE.muted })
      : table(
          all.map((item) => ({
            key: `sb-wipe-${item.hash}`,
            title: item.directory ?? `(unknown project) ${item.hash}`,
            titleColor: !item.directory || !item.exists ? TONE.gold : undefined,
            description: statusOf(item),
            value: item.live ? 'IN USE' : 'WIPE',
            valueColor: item.live ? (item.here ? TONE.foam : TONE.iris) : TONE.love,
            onPress: () => void wipe(item),
          })),
        ),
    ui.text(
      'Press a sandbox to wipe it: deletes its sandbox home folder and its saved settings and allow/block lists. The project itself is not touched. Sandboxes in use can not be wiped. Yellow: the project folder no longer exists.',
      {
        color: TONE.muted,
        size: 12,
        wrap: true,
        w: 'full',
      },
    ),
  ];

  const render = (view: View) => {
    app.ensure(target());
    return view.Memo('settings', `${app.version()}:${tick}:${app.project()}`, () => {
      const s = state();
      const list = screen.view;
      const all = screen.sandboxes;
      const sub = !!list || !!all;
      const title = list ? listTitle(list) : all ? 'All sandboxes' : 'Sandbox';
      const description = `${s?.directory ? shortPath(s.directory, s.home) : ''}${s?.backend ? ` · ${s.backend}` : ''}${s?.failed ? ' · failed to start' : ''}`;
      const body: UiNode[] = list
        ? listBody(list)
        : all
          ? sandboxesBody(all)
          : [
              ...(app.routed() ? [] : [table([projectRow()])]),
              table(settingRows()),
              ...(on() && s?.problem
                ? [ui.text(`Sandbox can't start: ${s.problem}`, { color: TONE.love, wrap: true, w: 'full' })]
                : []),
              ui.text('Settings are remembered for this project.', { color: TONE.muted, size: 12 }),
            ];
      return ui.col({ w: 'full', h: 'full', minH: 0 }, [
        ui.frame({ direction: 'row', px: 8, pt: 6, pb: 8, gap: 8, align: 'center' }, [
          ...(sub
            ? [ui.iconButton({ key: 'sb-back', icon: 'arrow-left', label: 'Back', variant: 'ghost', onPress: back })]
            : []),
          heading(title, description),
        ]),
        ui.col({ grow: 1, minH: 0, scrollY: true, px: 8, py: 12, gap: 6 }, body),
        ui.frame(
          { direction: 'row', px: 8, py: 6, gap: 4, align: 'center', border: 'border-weak', borderSides: [1, 0, 0, 0] },
          [
            ui.button({
              key: 'sb-config',
              icon: 'edit',
              text: 'opencode.jsonc',
              size: 'small',
              variant: 'ghost',
              help: 'Open opencode.jsonc, where the plugin options are',
              onPress: () => void configFile.open(app.routed()),
            }),
            ui.spacer({ grow: 1 }),
            ...(list
              ? [
                  ui.button({
                    key: 'sb-add',
                    text: 'Add entry',
                    size: 'small',
                    variant: 'ghost',
                    onPress: () => void add(),
                  }),
                ]
              : []),
            ...(all
              ? [
                  ui.button({
                    key: 'sb-refresh',
                    text: 'Refresh',
                    size: 'small',
                    variant: 'ghost',
                    onPress: () => void loadSandboxes(),
                  }),
                ]
              : []),
            ui.button({
              text: on() ? 'ON' : 'OFF',
              size: 'small',
              variant: on() ? 'contrast' : 'ghost',
              onPress: toggle,
            }),
          ],
        ),
      ]);
    });
  };

  return { open, render };
}
