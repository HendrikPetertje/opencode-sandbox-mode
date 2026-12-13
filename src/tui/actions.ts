import { createClipboard, createHostClipboard, createRendererClipboardAdapter } from '@opentui/core';
import { isValidEnvPattern, isValidPathEntry, type PathKind } from '../shared/env.ts';
import { isValid } from '../shared/patterns.ts';
import { type Payload, type SandboxInfo, sandboxReply } from '../shared/payload.ts';
import type { ListView } from '../shared/view.ts';
import type { App } from './state.ts';

/** Puts the `oc-sandbox` command prefix on the clipboard. */
export async function copyCommand(app: App, state: Payload | undefined) {
  const { context } = app;
  if (!state?.enabled) {
    context.ui.toast.show({
      variant: 'warning',
      title: 'Sandbox',
      message: `Turn the sandbox on first: ${state?.command?.name ?? 'oc-sandbox'} only works while it is on for this project.`,
    });
    return;
  }
  const PREFIX = state?.command?.prefix ?? '';
  if (!PREFIX) return;
  const clipboard = createClipboard({
    host: createHostClipboard(),
    terminal: createRendererClipboardAdapter(context.renderer),
  });
  try {
    const result = await clipboard.writeText(PREFIX, { destination: 'all-available', selection: 'clipboard' });
    const copied = result.host.status === 'written' || result.terminal.status === 'attempted';
    context.ui.toast.show(
      copied
        ? { variant: 'success', title: 'Sandbox', message: `Copied: ${PREFIX.trim()}` }
        : { variant: 'warning', title: 'Sandbox', message: "Couldn't reach the clipboard." },
    );
  } catch (error) {
    context.ui.toast.show({
      variant: 'error',
      title: 'Sandbox',
      message: `Couldn't copy: ${(error as Error)?.message ?? error}`,
    });
  } finally {
    void clipboard.dispose();
  }
}

/** Wipes a sandbox from the list: any project, also ones whose folder is gone. The server refuses live ones. */
export async function wipeSandbox(
  app: App,
  sessionID: string | undefined,
  item: SandboxInfo | undefined,
  entry: number,
  row: number,
) {
  const { context } = app;
  if (!item) return;
  if (item.live) {
    context.ui.toast.show({
      variant: 'warning',
      title: 'Sandbox',
      message: item.here
        ? 'The sandbox is on for this project. Turn it off first.'
        : 'The sandbox is on in another OpenCode. Turn it off there first.',
    });
    return;
  }
  const target = item.directory ?? `(unknown project) ${item.hash}`;
  const confirmed = await context.ui.dialog.confirm({
    title: 'Wipe this sandbox?',
    message: [
      target,
      item.directory && !item.exists ? 'The project folder no longer exists.' : '',
      '',
      `This deletes its sandbox home folder and its saved settings and allow/block lists (${item.allow} allow, ${item.deny} block).`,
      '',
      item.exists
        ? 'Cancel first if you want to keep white-listed or black-listed hosts: open that project and move them to the global lists (press p in its list).'
        : 'The white-listed and black-listed hosts of this project are lost with it.',
      '',
      "The project itself is not touched. This can't be undone.",
    ].join('\n'),
    label: { confirm: 'Wipe', cancel: 'Cancel' },
  });
  let selected = entry;
  if (confirmed) {
    try {
      const reply = await app.rpc().removeSandbox({ sessionID, directory: app.directory(), hash: item.hash });
      const { sandboxes, removed, reason } = sandboxReply(reply);
      if (sandboxes) selected = Math.min(selected, Math.max(0, sandboxes.length - 1));
      context.ui.toast.show(
        removed
          ? { variant: 'success', title: 'Sandbox', message: 'Wiped the sandbox.' }
          : { variant: 'warning', title: 'Sandbox', message: String(reason ?? 'Nothing was removed.') },
      );
    } catch (error) {
      context.ui.toast.show({
        variant: 'error',
        title: 'Sandbox',
        message: `Couldn't wipe it: ${(error as Error)?.message ?? error}`,
      });
    }
  }
  app.open(sessionID, undefined, row, selected);
}

/** Deletes this project's sandbox home and saved settings (only while the sandbox is off). */
export async function removeFiles(app: App, sessionID: string | undefined, current: Payload | undefined, row: number) {
  const { context } = app;
  if (!current || current.enabled) return;
  if (!current.files?.exists) {
    context.ui.toast.show({
      variant: 'info',
      title: 'Sandbox',
      message: 'The sandbox left no files for this project.',
    });
    return;
  }
  const allow = current.lists.project.allow.length;
  const deny = current.lists.project.deny.length;
  const confirmed = await context.ui.dialog.confirm({
    title: 'Remove sandbox files for this project?',
    message: [
      current.directory,
      '',
      `This deletes the sandbox home folder (${current.files.home}) and this project's saved settings and allow/block lists (${allow} allow, ${deny} block).`,
      '',
      'Cancel first if you want to keep any white-listed or black-listed hosts: move them to the global lists (open the project list and press p).',
      '',
      "The project itself is not touched. This can't be undone.",
    ].join('\n'),
    label: { confirm: 'Remove', cancel: 'Cancel' },
  });
  if (confirmed) {
    try {
      const reply = await app.rpc().removeFiles({ sessionID, directory: app.directory() });
      app.keep(sessionID, reply);
      const { removed, reason } = sandboxReply(reply);
      context.ui.toast.show(
        removed
          ? { variant: 'success', title: 'Sandbox', message: 'Removed the sandbox files for this project.' }
          : { variant: 'warning', title: 'Sandbox', message: String(reason ?? 'Nothing was removed.') },
      );
    } catch (error) {
      context.ui.toast.show({
        variant: 'error',
        title: 'Sandbox',
        message: `Couldn't remove the files: ${(error as Error)?.message ?? error}`,
      });
    }
  }
  app.open(sessionID, undefined, row);
}

/** Asks for a host regex, an ENV name or a PATH entry; shows a toast when it isn't valid. */
export async function promptPattern(app: App, list: ListView, title: string, value: string) {
  const { context } = app;
  const env = list.scope === 'env';
  const path = list.scope === 'path';
  const result = await context.ui.dialog.prompt({
    title,
    description: path
      ? list.kind === 'drop'
        ? 'A pattern for entries of your own PATH to remove; * matches anything and ~ is your real home, for example ~/.asdf/*'
        : 'An entry for PATH: ~/… is the sandbox home (~/.asdf/shims) and ./… is the project (./node_modules/.bin). No absolute paths, no ..'
      : env
        ? 'An environment variable name; * is allowed at the start or the end, for example AWS_* or *_TOKEN'
        : 'A regex tested against host:port, for example ^registry\\.npmjs\\.org:443$ or \\.example\\.com:443$',
    placeholder: path
      ? list.kind === 'drop'
        ? '~/.asdf/*'
        : '~/.asdf/shims'
      : env
        ? 'AWS_*'
        : '^www\\.example\\.com:443$',
    value,
  });
  const pattern = result?.trim();
  const valid = (text: string) =>
    path ? isValidPathEntry(list.kind as PathKind, text) : env ? isValidEnvPattern(text) : isValid(text);
  if (pattern && !valid(pattern)) {
    context.ui.toast.show({
      variant: 'error',
      title: 'Sandbox',
      message: path
        ? `Not a valid PATH entry: ${pattern}`
        : env
          ? `Not a valid variable name: ${pattern}`
          : `Not a valid regex: ${pattern}`,
    });
  }
  return pattern && valid(pattern) ? pattern : undefined;
}
