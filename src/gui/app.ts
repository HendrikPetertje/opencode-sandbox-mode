import ui from '@opencode/ui';
import { ASK_DIALOG_ID, createAsks } from './asks.ts';
import { createModal, DIALOG_ID } from './modal.ts';
import { createState } from './state.ts';

/** Builds the state and registers the dialogs, the header button, the start-screen titlebar button and the command. */
export function setupApp(ctx: WindowContext) {
  const app = createState(ctx);
  const Sessions = ctx.GetService('Sessions');
  const modal = createModal(app);
  const asks = createAsks(app);
  app.onApplied(asks.sync);

  ctx.AddDialog({ id: DIALOG_ID, size: 'x-large', render: modal.render });
  ctx.AddDialog({ id: ASK_DIALOG_ID, size: 'normal', render: asks.render, onDismiss: asks.dismiss });

  // In a session: next to the context and details buttons in the header.
  ctx.AddSlot({
    id: 'header',
    at: 'session.header',
    order: -9,
    render: (view, props) => {
      const target = props.sessionId ? { sessionID: props.sessionId, directory: props.directory } : {};
      app.ensure(target);
      return view.Memo('header', `${app.version()}:${props.sessionId}`, () => {
        const state = app.state(target);
        return ui.iconButton({
          icon: state?.enabled ? 'cube' : 'cube-off',
          label: 'Sandbox',
          help: state?.failed ? "Sandbox: can't start" : state?.enabled ? 'Sandbox: on' : 'Sandbox: off',
          variant: 'ghost',
          pressed: state?.enabled,
          onPress: modal.open,
        });
      });
    },
  });

  // On the start screen, where there is no session: it works on the project picked in the dialog.
  // The `iconOnly` option: the start screen's top bar shows only the icons (the text moves into the tooltip).
  const iconOnly = ctx.options.iconOnly === true;
  ctx.AddSlot({
    id: 'home',
    at: 'titlebar.end',
    render: (view, props) => {
      if (props.sessionId || Sessions.Routed()) return null;
      const target = app.current();
      app.ensure(target);
      return view.Memo('home', `${app.version()}:${app.project()}`, () => {
        const on = app.state(target)?.enabled ?? false;
        const common = {
          key: 'sb-home',
          icon: on ? 'cube' : 'cube-off',
          size: 'small',
          variant: 'ghost',
          pressed: on,
          help: `Sandbox ${on ? 'on' : 'off'} · settings`,
          onPress: modal.open,
        } as const;
        return iconOnly
          ? ui.iconButton({ ...common, label: 'Sandbox' })
          : ui.button({ ...common, text: `Sandbox ${on ? 'on' : 'off'}` });
      });
    },
  });

  // A key chord (`mod+shift+o`) from the `keybind` option; the TUI's `<leader>` forms have no desktop equivalent.
  const keybind = typeof ctx.options.keybind === 'string' ? ctx.options.keybind : undefined;
  ctx.AddCommand({
    id: 'open',
    title: 'Sandbox settings',
    group: 'Sandbox',
    slash: { name: 'sandbox' },
    bind: keybind && !keybind.includes('<leader>') && keybind !== 'none' ? keybind : undefined,
    run: modal.open,
  });
}
