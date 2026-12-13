import { onCleanup } from 'solid-js';
import { DOUBLE_TAP_MS } from '../../shared/view.ts';

export interface KeyActions {
  /** Whether a sub-dialog (prompt, confirm) is open on top: keys are ignored then. */
  subOpen: () => boolean;
  inList: () => boolean;
  inSandboxes: () => boolean;
  move: (delta: number) => void;
  back: () => void;
  change: (step: -1 | 1) => void;
  edit: () => Promise<void>;
  add: () => Promise<void>;
  remove: () => void;
  promote: () => boolean | undefined;
  editEnvList: () => boolean | undefined;
  openTracked: () => unknown;
  loadSandboxes: () => Promise<void>;
  toggle: () => void;
}

/** Vim-like keys for the dialog, on the document so they keep working after a click moved focus away. */
export function installKeys(a: KeyActions) {
  let pendingD = 0;
  let pendingG = 0;

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.altKey) return;
    const k = e.key;
    const view = a.inList();
    const sublist = view || a.inSandboxes();
    if (e.ctrlKey) {
      if (k === 'd') a.move(10);
      else if (k === 'u') a.move(-10);
      else return;
      return e.preventDefault();
    }
    if (k === 'j' || k === 'ArrowDown') a.move(1);
    else if (k === 'k' || k === 'ArrowUp') a.move(-1);
    else if (k === 'g') {
      const now = Date.now();
      if (now - pendingG < DOUBLE_TAP_MS) a.move(-100000);
      pendingG = now;
    } else if (k === 'G' || k === 'End') a.move(100000);
    else if (k === 'Home') a.move(-100000);
    else if (k === 'h' || k === 'ArrowLeft' || k === 'Backspace')
      sublist ? a.back() : k === 'Backspace' ? undefined : a.change(-1);
    else if (k === 'l' || k === 'ArrowRight' || k === ' ') {
      if (sublist) return;
      a.change(1);
    } else if (k === 'Enter') {
      if (view) void a.edit();
      else if (a.inSandboxes()) return;
      else a.change(1);
    } else if (k === 'e') {
      if (view) void a.edit();
      else if (a.editEnvList() === false) return;
    } else if (k === 'o') {
      if (sublist || a.openTracked() === false) return;
    } else if (k === 'r') {
      if (!a.inSandboxes()) return;
      void a.loadSandboxes();
    } else if (k === 'a') {
      if (!view) return;
      void a.add();
    } else if (k === 'p') {
      if (!view || a.promote() === false) return;
    } else if (k === 'd') {
      if (!sublist) return;
      const now = Date.now();
      if (now - pendingD < DOUBLE_TAP_MS) {
        pendingD = 0;
        a.remove();
      } else pendingD = now;
    } else if (k === '-') a.toggle();
    else return;
    e.preventDefault();
  };
  const onDocKey = (e: KeyboardEvent) => {
    if (a.subOpen()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('input, textarea, select, [role="menu"], [role="listbox"], [contenteditable="true"]')) return;
    if ((e.key === 'Enter' || e.key === ' ') && target?.closest?.('button')) return;
    onKey(e);
  };
  document.addEventListener('keydown', onDocKey);
  onCleanup(() => document.removeEventListener('keydown', onDocKey));
}
