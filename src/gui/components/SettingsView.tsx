import { For, Show } from 'solid-js';
import type { ProjectSettings, SettingRow } from '../../shared/options.ts';
import { listEntries, listKey } from '../../shared/view.ts';
import type { Session, State } from '../state.ts';
import { CHOICES, COLOR, muted, rowStyle, scroller, VALUE_COLOR } from '../theme.ts';

export const SettingsView = (props: {
  app: State;
  session: Session;
  row: () => number;
  setRow: (index: number) => void;
  change: (step: -1 | 1) => void;
}) => {
  const { ctx, store, key, call } = props.app;
  const ui = ctx.ui;
  const state = () => store.states[key(props.session)];
  const on = () => state()?.enabled ?? false;
  const linked = () => state()?.linkedNetwork ?? false;

  const valueText = (setting: SettingRow) => {
    if (setting.key === 'openState') return state()?.stateDir ?? '';
    if (setting.key === 'copyCommand') return state()?.command?.placeholder ?? '';
    if (setting.key === 'removeFiles') return on() ? 'disabled' : state()?.files?.exists ? '›' : 'nothing to remove';
    if (setting.key === 'sandboxes') {
      const count = state()?.sandboxCount ?? 0;
      return `${count} ${count === 1 ? 'entry' : 'entries'} ›`;
    }
    const list = listKey(setting.key);
    if (list) {
      const lists = state()?.lists;
      const count = lists ? listEntries(lists, list).length : 0;
      const extra =
        list.scope === 'global'
          ? (state()?.lists.config[list.kind as 'allow' | 'deny'].length ?? 0)
          : list.scope === 'path'
            ? (state()?.lists.pathConfig[list.kind]?.length ?? 0)
            : 0;
      return `${count} ${count === 1 ? 'entry' : 'entries'}${extra ? ` + ${extra} from config` : ''} ›`;
    }
    const value = state()?.settings[setting.key as keyof ProjectSettings];
    if (setting.key === 'forwardEnvMode') {
      const names = state()?.lists.env[value === 'deny' ? 'deny' : 'allow'].length ?? 0;
      return value === 'allow' ? `on: whitelist (${names})` : value === 'deny' ? `on: blacklist (${names})` : 'off';
    }
    if (setting.key === 'storage') return value === 'project' ? 'project-tracked' : 'local';
    if (setting.key === 'networkOut' && value === 'ask' && state()?.askSupported === false)
      return 'ask (needs python3 or node; acts as closed)';
    if (setting.key === 'localhost' && linked()) return 'n/a on Linux';
    return typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value);
  };
  const valueColor = (setting: SettingRow) => {
    if (setting.key === 'removeFiles') return !on() && state()?.files?.exists ? COLOR.love : COLOR.muted;
    if (
      setting.key === 'openState' ||
      setting.key === 'sandboxes' ||
      setting.key === 'copyCommand' ||
      listKey(setting.key)
    )
      return COLOR.iris;
    if (setting.key === 'localhost' && linked()) return COLOR.muted;
    const value = state()?.settings[setting.key as keyof ProjectSettings];
    if (typeof value === 'boolean') return value ? COLOR.foam : COLOR.muted;
    return VALUE_COLOR[String(value)] ?? COLOR.gold;
  };
  const labelColor = (setting: SettingRow) =>
    setting.key === 'removeFiles'
      ? on()
        ? COLOR.muted
        : COLOR.love
      : listKey(setting.key) ||
          setting.key === 'openState' ||
          setting.key === 'sandboxes' ||
          setting.key === 'copyCommand'
        ? COLOR.iris
        : undefined;
  const description = () => {
    const setting = state()?.rows[props.row()];
    if (setting?.key === 'removeFiles' && on()) return 'This option is disabled while the sandbox is enabled';
    if (setting?.key === 'copyCommand') return state()?.command?.guide ?? setting.description;
    const trackedError = state()?.tracked?.error;
    if (setting?.key === 'storage' && trackedError) {
      return `${setting.description}\n\nThe settings file can't be used, so the last good settings stay in force: ${trackedError}`;
    }
    if (setting?.key === 'forwardEnvMode' && state()?.settings.forwardEnvMode === 'off')
      return `${setting.description}\n\nThere is nothing to edit while this is off.`;
    return setting?.description ?? '';
  };

  /** Booleans are switches, the few multi-value settings are dropdowns, everything else is text that acts on click. */
  const Control = (p: { setting: SettingRow; index: number }) => {
    const setting = p.setting;
    const value = () => state()?.settings[setting.key as keyof ProjectSettings];
    const stop = (e: Event) => {
      e.stopPropagation();
      props.setRow(p.index);
    };
    if (typeof value() === 'boolean' && !listKey(setting.key) && !(setting.key === 'localhost' && linked())) {
      return (
        <span onClick={stop}>
          <ui.Switch
            label={setting.label}
            hideLabel
            checked={value() as boolean}
            onChange={() => void call('setSetting', props.session, { key: setting.key, step: 1 })}
          />
        </span>
      );
    }
    const choices = CHOICES[setting.key];
    if (choices && !(setting.key === 'networkIn' && linked())) {
      return (
        <span onClick={stop}>
          <ui.Select
            label={setting.label}
            options={choices}
            value={String(value())}
            onChange={(next) => void call('setSetting', props.session, { key: setting.key, value: next })}
          />
        </span>
      );
    }
    return (
      <span
        style={{
          'font-weight': 600,
          color:
            on() || setting.key === 'removeFiles' || setting.key === 'sandboxes' ? valueColor(setting) : COLOR.muted,
        }}
      >
        {valueText(setting)}
      </span>
    );
  };

  return (
    <>
      <div style={scroller}>
        <For each={state()?.rows ?? []}>
          {(setting, index) => (
            <div
              data-selected={index() === props.row()}
              style={rowStyle(index() === props.row())}
              onClick={() => {
                props.setRow(index());
                props.change(1);
              }}
            >
              <span style={{ width: '260px', 'flex-shrink': 0, color: labelColor(setting) }}>{setting.label}</span>
              <Control setting={setting} index={index()} />
            </div>
          )}
        </For>
      </div>
      <div
        style={{
          'flex-shrink': 0,
          'max-height': '35%',
          'overflow-y': 'auto',
          'border-top': '1px solid var(--border-weak-base, rgba(128,128,128,.25))',
          'padding-top': '8px',
          'margin-top': '8px',
        }}
      >
        <div style={{ ...muted, 'white-space': 'pre-wrap' }}>{description()}</div>
        <Show when={linked()}>
          <div style={{ ...muted, 'margin-top': '8px' }}>
            On Linux, network in and out change together: the sandbox gets its own network, which either lets traffic
            through both ways (open) or not at all (ask, closed). Localhost is the sandbox's own, not this machine's.
          </div>
        </Show>
        <Show when={on() ? state()?.problem : undefined}>
          {(problem) => (
            <div style={{ color: COLOR.love, 'margin-top': '8px' }}>{`Sandbox can't start: ${problem()}`}</div>
          )}
        </Show>
        <div style={{ ...muted, 'margin-top': '8px' }}>Settings are remembered for this project.</div>
      </div>
    </>
  );
};
