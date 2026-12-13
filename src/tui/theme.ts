import { RGBA } from '@opentui/core';
import { VALUE_TONE } from '../shared/view.ts';

export const ICON = {
  cube: '\u{F01A7}',
  cubeOff: '\u{F141D}',
  power: '\uF011',
  globe: '\uF0AC',
  shield: '\uF132',
};
export const MODAL_MARGIN = 2;
/** OpenCode's dialog adds one row of top padding around the plugin's content. */
export const DIALOG_CHROME = 1;
export const MODAL_MIN = 10;
/** From this terminal width the settings modal uses the wider dialog size. */
export const WIDE_MODAL_MIN_COLUMNS = 124;

// Terminal palette slots, so Ghostty's Rosé Pine (or any theme) supplies the
// colours: 1 love, 2 pine, 3 gold, 4 foam, 5 iris, 8 muted. The hex values
// are only used when the terminal palette is unknown.
export function ansi(index: number, fallback: string): RGBA | string {
  // An older host's OpenTUI has no `fromIndex`.
  if (typeof RGBA?.fromIndex === 'function') {
    try {
      return RGBA.fromIndex(index, fallback);
    } catch {}
  }
  return fallback;
}
export const COLOR = {
  love: ansi(1, '#eb6f92'),
  pine: ansi(2, '#31748f'),
  gold: ansi(3, '#f6c177'),
  foam: ansi(4, '#9ccfd8'),
  iris: ansi(5, '#c4a7e7'),
  muted: ansi(8, '#6e6a86'),
  surface: ansi(0, '#26233a'),
};

export const VALUE_COLOR: Record<string, RGBA | string> = Object.fromEntries(
  Object.entries(VALUE_TONE).map(([value, tone]) => [value, COLOR[tone]]),
);
