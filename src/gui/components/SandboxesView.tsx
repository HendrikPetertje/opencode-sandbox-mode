import { For, Show } from 'solid-js';
import type { SandboxInfo } from '../../shared/payload.ts';
import { COLOR, muted, rowStyle, scroller } from '../theme.ts';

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

export const SandboxesView = (props: {
  sandboxes: () => SandboxInfo[] | undefined;
  entry: () => number;
  setEntry: (index: number) => void;
}) => (
  <>
    <div style={scroller}>
      <For each={props.sandboxes() ?? []}>
        {(item, index) => (
          <div
            data-selected={index() === props.entry()}
            style={{ ...rowStyle(index() === props.entry()), 'flex-direction': 'column', gap: '0' }}
            onClick={() => props.setEntry(index())}
          >
            <div
              style={{
                display: 'flex',
                gap: '8px',
                color: !item.directory || !item.exists ? COLOR.gold : undefined,
              }}
            >
              <span style={{ color: item.here ? COLOR.foam : item.elsewhere ? COLOR.iris : COLOR.muted }}>●</span>
              <span>{item.directory ?? `(unknown project) ${item.hash}`}</span>
            </div>
            <div style={{ ...muted, 'padding-left': '20px' }}>{statusOf(item)}</div>
          </div>
        )}
      </For>
      <Show when={(props.sandboxes() ?? []).length === 0}>
        <div style={muted}>No sandboxes yet.</div>
      </Show>
    </div>
    <div
      style={{
        'flex-shrink': 0,
        'border-top': '1px solid var(--border-weak-base, rgba(128,128,128,.25))',
        'padding-top': '8px',
        'margin-top': '8px',
        ...muted,
      }}
    >
      <div>
        {props.sandboxes()?.[props.entry()]?.live
          ? 'In use. Turn its sandbox off (in that OpenCode) before wiping it.'
          : props.sandboxes()?.[props.entry()]
            ? 'Press dd to wipe it: deletes its sandbox home folder and its saved settings and allow/block lists. The project itself is not touched.'
            : ''}
      </div>
      <div>Yellow: the project folder no longer exists.</div>
    </div>
  </>
);
