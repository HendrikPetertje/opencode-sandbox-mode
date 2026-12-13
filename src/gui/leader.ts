/**
 * Leader-key shortcuts for the desktop window, like the TUI's `<leader>x` binds. The desktop has no leader concept, so
 * this listens on the document: the leader chord (default ctrl+o) arms a short window, and the next key runs the
 * command bound to `<leader>x`. A bind without `<leader>` (like ctrl+r) runs on its own. The armed state lives on
 * `window`, so every plugin using this file shares one leader.
 *
 * A bind is `<leader>d`, `<leader>shift+k`, `ctrl+r`. The leader chord comes from the plugin option `leader`.
 */
declare global {
  interface Window {
    __opencodeLeader?: { armedUntil: number };
  }
}

export const DEFAULT_LEADER = 'ctrl+o';
const ARMED_MS = 1500;

interface Chord {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

function parse(spec: string): Chord {
  const parts = spec
    .toLowerCase()
    .split('+')
    .map((part) => part.trim());
  const key = parts.pop() ?? '';
  const mods = new Set(parts);
  return {
    key: key === 'return' ? 'enter' : key === 'space' ? ' ' : key,
    ctrl: mods.has('ctrl'),
    alt: mods.has('alt') || mods.has('option'),
    shift: mods.has('shift'),
    meta: mods.has('meta') || mods.has('cmd') || mods.has('super'),
  };
}

function matches(event: KeyboardEvent, chord: Chord): boolean {
  const key = event.key.toLowerCase();
  return (
    key === chord.key &&
    event.ctrlKey === chord.ctrl &&
    event.altKey === chord.alt &&
    event.metaKey === chord.meta &&
    (chord.shift ? event.shiftKey : true)
  );
}

export interface Binding {
  /** `<leader>d`, `ctrl+r`, ... */
  bind: string | undefined;
  run: () => void;
}

export function installLeader(leader: string | undefined, bindings: Binding[]): () => void {
  const shared = (window.__opencodeLeader ??= { armedUntil: 0 });
  const leaderChord = parse(leader || DEFAULT_LEADER);
  const entries = bindings
    .filter((binding): binding is Binding & { bind: string } => !!binding.bind && binding.bind !== 'none')
    .map((binding) => {
      const viaLeader = binding.bind.startsWith('<leader>');
      return {
        viaLeader,
        chord: parse(viaLeader ? binding.bind.slice('<leader>'.length) : binding.bind),
        run: binding.run,
      };
    });

  const onKey = (event: KeyboardEvent) => {
    if (event.repeat) return;
    if (matches(event, leaderChord)) {
      shared.armedUntil = Date.now() + ARMED_MS;
      event.preventDefault();
      return;
    }
    const armed = Date.now() < shared.armedUntil;
    const hit = entries.find((entry) => entry.viaLeader === armed && matches(event, entry.chord));
    if (!hit) return;
    // Whichever plugin owns the bind consumes the armed state; others sharing it see it consumed after this event.
    event.preventDefault();
    if (armed) queueMicrotask(() => void (shared.armedUntil = 0));
    hit.run();
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}
