import { usePlugin } from '@opencode/plugin/tui';
import type { ScrollBoxRenderable } from '@opentui/core';
import type { SandboxInfo } from '../../shared/payload.ts';
import { COLOR } from '../theme.ts';

const statusOf = (item: SandboxInfo) => {
  const state = item.here
    ? 'on in this OpenCode'
    : item.elsewhere
      ? 'on in another OpenCode'
      : item.enabled
        ? 'on, but no OpenCode is running it'
        : 'off';
  const parts = [state];
  if (item.directory && !item.exists) parts.push('project folder is gone');
  if (!item.directory) parts.push('only a leftover home folder');
  if (item.current) parts.push('this project');
  parts.push(`${item.allow} allow, ${item.deny} block`);
  return parts.join(' · ');
};

export const SandboxesView = (props: {
  items: () => SandboxInfo[];
  entry: () => number;
  setEntry: (index: number) => void;
  scrollRef: (el: ScrollBoxRenderable) => void;
}) => {
  const ctx = usePlugin();
  return (
    <scrollbox ref={props.scrollRef} flexGrow={1} flexBasis={0} minHeight={0}>
      {props.items().map((item, index) => (
        <box
          flexDirection="column"
          flexShrink={0}
          backgroundColor={index === props.entry() ? COLOR.surface : undefined}
          onMouseUp={() => props.setEntry(index)}
        >
          <box flexDirection="row" gap={1}>
            <text fg={item.here ? COLOR.foam : item.elsewhere ? COLOR.iris : COLOR.muted}>●</text>
            <text fg={!item.directory || !item.exists ? COLOR.gold : ctx.theme.text.base}>
              {item.directory ?? `(unknown project) ${item.hash}`}
            </text>
          </box>
          <text fg={COLOR.muted}>{`  ${statusOf(item)}`}</text>
        </box>
      ))}
      {props.items().length === 0 && <text fg={COLOR.muted}>No sandboxes yet.</text>}
      <box height={1} flexShrink={0} />
      <text fg={COLOR.muted} wrapMode="word">
        {(() => {
          const item = props.items()[props.entry()];
          if (!item) return '';
          if (item.live) return 'In use. Turn its sandbox off (in that OpenCode) before wiping it.';
          return 'Press dd to wipe it: deletes its sandbox home folder and its saved settings and allow/block lists. The project itself is not touched.';
        })()}
      </text>
      <text fg={COLOR.muted}>Yellow: the project folder no longer exists.</text>
    </scrollbox>
  );
};
