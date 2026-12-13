import { usePlugin } from '@opencode/plugin/tui';
import type { ScrollBoxRenderable } from '@opentui/core';
import type { ListView } from '../../shared/view.ts';
import { COLOR } from '../theme.ts';

export const ListEditor = (props: {
  view: () => ListView;
  entries: () => string[];
  configEntries: () => string[];
  entry: () => number;
  setEntry: (index: number) => void;
  scrollRef: (el: ScrollBoxRenderable) => void;
}) => {
  const ctx = usePlugin();
  const kind = () => props.view().kind;
  return (
    <scrollbox ref={props.scrollRef} flexGrow={1} flexBasis={0} minHeight={0}>
      {props.entries().map((pattern, index) => (
        <box
          flexDirection="row"
          flexShrink={0}
          gap={1}
          backgroundColor={index === props.entry() ? COLOR.surface : undefined}
          onMouseUp={() => props.setEntry(index)}
        >
          <text fg={kind() === 'allow' ? COLOR.foam : kind() === 'deny' ? COLOR.love : COLOR.iris}>
            {kind() === 'allow' ? '✓' : kind() === 'deny' ? '✗' : '›'}
          </text>
          <text fg={ctx.theme.text.base}>{pattern}</text>
        </box>
      ))}
      {props.entries().length === 0 && <text fg={COLOR.muted}>No entries. Press a to add one.</text>}
      {props.configEntries().length > 0 && (
        <>
          <box height={1} flexShrink={0} />
          <text fg={COLOR.muted}>From opencode.jsonc (edit them there):</text>
          {props.configEntries().map((pattern) => (
            <text fg={COLOR.muted}>{`  ${pattern}`}</text>
          ))}
        </>
      )}
    </scrollbox>
  );
};
