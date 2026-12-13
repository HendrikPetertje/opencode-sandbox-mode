import { For, Show } from 'solid-js';
import type { ListView } from '../../shared/view.ts';
import { COLOR, muted, rowStyle, scroller } from '../theme.ts';

export const ListEditor = (props: {
  view: () => ListView;
  entries: () => string[];
  configEntries: () => string[];
  entry: () => number;
  setEntry: (index: number) => void;
  edit: () => Promise<void>;
}) => (
  <div style={scroller}>
    <For each={props.entries()}>
      {(pattern, index) => (
        <div
          data-selected={index() === props.entry()}
          style={rowStyle(index() === props.entry())}
          onClick={() => props.setEntry(index())}
          onDblClick={() => void props.edit()}
        >
          <span
            style={{
              color:
                props.view().kind === 'allow' ? COLOR.foam : props.view().kind === 'deny' ? COLOR.love : COLOR.iris,
            }}
          >
            {props.view().kind === 'allow' ? '✓' : props.view().kind === 'deny' ? '✗' : '›'}
          </span>
          <span style={{ 'font-family': 'var(--font-mono, monospace)', 'word-break': 'break-all' }}>{pattern}</span>
        </div>
      )}
    </For>
    <Show when={props.entries().length === 0}>
      <div style={muted}>No entries. Press a to add one.</div>
    </Show>
    <Show when={props.configEntries().length > 0}>
      <div style={{ ...muted, 'margin-top': '12px' }}>From opencode.jsonc (edit them there):</div>
      <For each={props.configEntries()}>
        {(pattern) => (
          <div style={{ ...muted, 'padding-left': '16px', 'font-family': 'var(--font-mono, monospace)' }}>
            {pattern}
          </div>
        )}
      </For>
    </Show>
  </div>
);
