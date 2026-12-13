import { usePlugin } from '@opencode/plugin/tui';
import { type RGBA, TextAttributes } from '@opentui/core';
import type { AskInfo } from '../../shared/payload.ts';
import type { Store } from '../state.ts';
import { COLOR, ICON } from '../theme.ts';

export const AskPopup = (props: {
  ask: AskInfo;
  store: Store;
  answer: (ask: AskInfo, choice: string) => Promise<void>;
}) => {
  const ctx = usePlugin();
  const { answer } = props;
  const live = () => props.store.asks.find((entry) => entry.id === props.ask.id) ?? props.ask;
  const left = () => Math.max(0, Math.ceil((live().deadline - props.store.now) / 1000));
  ctx.keymap.layer(() => ({
    mode: 'global',
    priority: 20,
    commands: [
      { bind: 'a', run: () => void answer(props.ask, 'allow') },
      { bind: 'w', run: () => void answer(props.ask, 'whitelist') },
      { bind: 'r', run: () => void answer(props.ask, 'reject') },
      { bind: 'b', run: () => void answer(props.ask, 'blacklist') },
    ],
  }));
  const Choice = (p: { label: string; choice: string; color: RGBA | string }) => (
    <text fg={p.color} attributes={TextAttributes.BOLD} onMouseUp={() => void answer(props.ask, p.choice)}>
      {p.label}
    </text>
  );
  return (
    <box flexDirection="column" paddingLeft={2} paddingRight={2}>
      <box flexDirection="row" gap={1}>
        <text fg={COLOR.iris}>{ICON.cube}</text>
        <text fg={COLOR.iris} attributes={TextAttributes.BOLD}>
          Sandbox: connect to a new host?
        </text>
      </box>
      <box height={1} />
      <text fg={ctx.theme.text.base} attributes={TextAttributes.BOLD}>
        {live().target}
      </text>
      {live().command && <text fg={COLOR.muted} wrapMode="word">{`probably from: ${live().command}`}</text>}
      <text fg={COLOR.muted}>{live().directory}</text>
      <box height={1} />
      <text
        fg={left() <= 5 ? COLOR.love : COLOR.gold}
      >{`${left()}s left, then the connection is refused${live().quiet ? '' : ' and the agent stops'}`}</text>
      <box height={1} />
      <box flexDirection="row" gap={2}>
        <Choice label="(a)llow" choice="allow" color={COLOR.foam} />
        <Choice label="(w)hite-list" choice="whitelist" color={COLOR.pine} />
        <Choice label="(r)eject" choice="reject" color={COLOR.gold} />
        <Choice label="(b)lack-list" choice="blacklist" color={COLOR.love} />
      </box>
      <text fg={COLOR.muted} wrapMode="word">
        allow / reject: for this session · white-list / black-list: saved for this project
      </text>
    </box>
  );
};
