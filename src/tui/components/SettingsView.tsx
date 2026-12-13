import { usePlugin } from '@opencode/plugin/tui';
import { type ScrollBoxRenderable, TextAttributes } from '@opentui/core';
import { Show } from 'solid-js';
import type { ProjectSettings, SettingRow } from '../../shared/options.ts';
import type { Payload } from '../../shared/payload.ts';
import { listEntries, listKey } from '../../shared/view.ts';
import { COLOR, VALUE_COLOR } from '../theme.ts';

export const SettingsView = (props: {
  state: () => Payload | undefined;
  row: () => number;
  /** A click on a row selects it and changes it one step. */
  pick: (index: number) => void;
  scrollRef: (el: ScrollBoxRenderable) => void;
}) => {
  const ctx = usePlugin();
  const state = props.state;
  const linked = () => state()?.linkedNetwork ?? false;
  const on = () => state()?.enabled ?? false;
  const valueText = (setting: SettingRow) => {
    if (setting.key === 'openState') return state()?.stateDirLabel ?? '';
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
    if (setting.key === 'networkOut' && value === 'ask' && state()?.askSupported === false) {
      return 'ask (needs python3 or node; acts as closed)';
    }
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

  // The label column fits the longest label shown (the remove row only exists while the sandbox is off).
  const labelWidth = () => Math.max(20, ...(state()?.rows ?? []).map((setting) => setting.label.length + 1));
  const description = () => {
    const setting = state()?.rows[props.row()];
    if (setting?.key === 'removeFiles' && on()) return 'This option is disabled while the sandbox is enabled';
    if (setting?.key === 'copyCommand') return state()?.command?.guide ?? setting.description;
    const trackedError = state()?.tracked?.error;
    if (setting?.key === 'storage' && trackedError) {
      return `${setting.description}\n\nThe settings file can't be used, so the last good settings stay in force: ${trackedError}`;
    }
    if (setting?.key === 'forwardEnvMode' && state()?.settings.forwardEnvMode === 'off') {
      return `${setting.description}\n\nThere is nothing to edit while this is off.`;
    }
    return setting?.description ?? '';
  };

  return (
    <scrollbox ref={props.scrollRef} flexGrow={1} flexBasis={0} minHeight={0}>
      {(state()?.rows ?? []).map((setting, index) => (
        <box
          flexDirection="row"
          flexShrink={0}
          gap={1}
          backgroundColor={index === props.row() ? COLOR.surface : undefined}
          onMouseUp={() => props.pick(index)}
        >
          <text
            fg={
              setting.key === 'removeFiles'
                ? on()
                  ? COLOR.muted
                  : COLOR.love
                : listKey(setting.key) ||
                    setting.key === 'openState' ||
                    setting.key === 'sandboxes' ||
                    setting.key === 'copyCommand'
                  ? COLOR.iris
                  : ctx.theme.text.base
            }
            width={labelWidth()}
          >
            {setting.label}
          </text>
          <text
            fg={
              on() || setting.key === 'removeFiles' || setting.key === 'sandboxes' ? valueColor(setting) : COLOR.muted
            }
            attributes={TextAttributes.BOLD}
          >
            {valueText(setting)}
          </text>
        </box>
      ))}
      <box height={1} flexShrink={0} />
      <text fg={COLOR.muted} wrapMode="word">
        {description()}
      </text>
      <box height={1} flexShrink={0} />
      {linked() && (
        <text fg={COLOR.muted} wrapMode="word">
          On Linux, network in and out change together: the sandbox gets its own network, which either lets traffic
          through both ways (open) or not at all (ask, closed). Localhost is the sandbox's own, not this machine's.
        </text>
      )}
      <Show when={on() ? state()?.problem : undefined}>
        {(problem) => <text fg={COLOR.love} wrapMode="word">{`Sandbox can't start: ${problem()}`}</text>}
      </Show>
      <text fg={COLOR.muted}>Settings are remembered for this project.</text>
    </scrollbox>
  );
};
