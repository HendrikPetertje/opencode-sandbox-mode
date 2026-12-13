import { createEffect, on as track } from 'solid-js';
import type { App } from '../state.ts';
import { COLOR, ICON } from '../theme.ts';

export const FooterIcon = (props: { app: App; sessionID?: string }) => {
  const { app } = props;
  const state = () => app.store.states[app.key(props.sessionID)];
  createEffect(
    track(
      () => props.sessionID,
      (id) => void app.refresh(id),
    ),
  );
  const color = () => (!state()?.enabled ? COLOR.muted : state()?.failed ? COLOR.love : COLOR.foam);
  return (
    <box flexDirection="row" flexShrink={0} onMouseUp={() => app.open(props.sessionID)}>
      <text fg={color()}>{state()?.enabled ? ICON.cube : ICON.cubeOff}</text>
    </box>
  );
};
