import { Command, Slot, TitlebarItem } from '@opencode/plugin/gui';
import { createEffect, on as track } from 'solid-js';
import { createAsks } from './asks.tsx';
import { Modal } from './components/Modal.tsx';
import type { Ctx } from './declarations.ts';
import { installLeader } from './leader.ts';
import { createState, type Session } from './state.ts';

/** Builds the state and registers the header button, titlebar item, command and keybind. Returns the cleanup. */
export function setupApp(ctx: Ctx) {
  const state = createState(ctx);
  const asks = createAsks(state);
  state.onApplied(asks.sync);
  const { store, key, refresh } = state;

  const openModal = (session: Session) => {
    void refresh(session);
    ctx.dialogs.open((dialog) => <Modal app={state} session={session} close={dialog.close} />);
  };

  // In a session: next to the context and details buttons in the header.
  ctx.add(Slot, {
    at: 'session.header',
    order: -9,
    render: (input) => {
      createEffect(
        track(
          () => input.session.id,
          () => void refresh(input.session),
        ),
      );
      const current = () => store.states[key(input.session)];
      return (
        <ctx.ui.Tooltip
          value={current()?.failed ? "Sandbox: can't start" : current()?.enabled ? 'Sandbox: on' : 'Sandbox: off'}
        >
          <ctx.ui.IconButton
            icon={current()?.enabled ? ctx.icons.cube : ctx.icons.cubeOff}
            label="Sandbox"
            variant="ghost"
            pressed={current()?.enabled}
            onClick={() => openModal(input.session)}
          />
        </ctx.ui.Tooltip>
      );
    },
  });

  // On the start screen, where there is no session.
  ctx.add(TitlebarItem, (): TitlebarItem | undefined => {
    if (ctx.sessions.current()) return undefined;
    const home = store.states.home;
    return {
      id: 'sandbox-mode',
      label: home?.enabled ? 'Sandbox on' : 'Sandbox off',
      icon: home?.enabled ? ctx.icons.cube : ctx.icons.cubeOff,
      pressed: home?.enabled,
      run: () => openModal(undefined),
    };
  });

  ctx.add(Command, () => ({
    id: 'open',
    title: 'Sandbox settings',
    group: 'Sandbox',
    slash: { name: 'sandbox' },
    run: () => openModal(ctx.sessions.current()),
  }));

  // The TUI's `<leader>o` (the `keybind` option, `leader` for the leader chord; default ctrl+o).
  const offKeys = installLeader(ctx.options.leader as string | undefined, [
    {
      bind: typeof ctx.options.keybind === 'string' ? ctx.options.keybind : '<leader>o',
      run: () => openModal(ctx.sessions.current()),
    },
  ]);

  return () => {
    state.dispose();
    asks.dispose();
    offKeys();
  };
}
