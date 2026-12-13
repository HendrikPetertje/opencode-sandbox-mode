import { For, onCleanup, Show } from 'solid-js';
import type { AskInfo } from '../../shared/payload.ts';
import type { Ctx } from '../declarations.ts';
import { ASK_CHOICES, COLOR } from '../theme.ts';

export const AskDialog = (props: {
  ctx: Ctx;
  ask: AskInfo;
  now: () => number;
  answer: (ask: AskInfo, choice: string) => Promise<void>;
  closed: () => void;
}) => {
  const ui = props.ctx.ui;
  const left = () => Math.max(0, Math.ceil((props.ask.deadline - props.now()) / 1000));
  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const hit = ASK_CHOICES.find((entry) => entry.key === event.key.toLowerCase());
    if (!hit) return;
    event.preventDefault();
    void props.answer(props.ask, hit.choice);
  };
  document.addEventListener('keydown', onKey, true);
  onCleanup(() => {
    document.removeEventListener('keydown', onKey, true);
    props.closed();
  });
  return (
    <ui.Dialog
      size="fit"
      title={`Allow a connection to ${props.ask.target}?`}
      description={`${props.ask.directory} · refused in ${left()}s without an answer`}
      footer={
        <div style={{ display: 'flex', 'flex-wrap': 'wrap', 'justify-content': 'center', gap: '8px', width: '100%' }}>
          <For each={ASK_CHOICES}>
            {(entry) => (
              <ui.Button
                variant={entry.variant}
                size="normal"
                onClick={() => void props.answer(props.ask, entry.choice)}
              >
                {`${entry.label} (${entry.key})`}
              </ui.Button>
            )}
          </For>
        </div>
      }
    >
      <div style={{ width: 'min(520px, 70vw)', 'max-width': '100%', 'box-sizing': 'border-box', overflow: 'hidden' }}>
        <Show when={props.ask.command}>
          <code
            style={{ display: 'block', 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere', color: COLOR.muted }}
          >
            {props.ask.command}
          </code>
        </Show>
        <div style={{ color: COLOR.muted, 'margin-top': '8px' }}>
          Always allow / block saves this exact host and port in the project list.
        </div>
      </div>
    </ui.Dialog>
  );
};
