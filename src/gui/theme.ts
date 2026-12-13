import { VALUE_TONE } from '../shared/view.ts';

export const COLOR = {
  love: 'var(--icon-critical-base, #eb6f92)',
  gold: 'var(--icon-warning-base, #f6c177)',
  foam: 'var(--icon-success-base, #9ccfd8)',
  iris: 'var(--icon-info-base, #c4a7e7)',
  muted: 'var(--text-weak, #6e6a86)',
};
export const SELECTED = 'var(--surface-raised-base-hover, rgba(128,128,128,.2))';
export const VALUE_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(VALUE_TONE).map(([value, tone]) => [value, COLOR[tone]]),
);

export const ASK_CHOICES = [
  { choice: 'allow', key: 'a', label: 'Allow once', variant: 'contrast' },
  { choice: 'reject', key: 'r', label: 'Reject once', variant: 'neutral' },
  { choice: 'whitelist', key: 'w', label: 'Always allow', variant: 'ghost' },
  { choice: 'blacklist', key: 'b', label: 'Always block', variant: 'danger' },
] as const;

export const CHOICES: Record<string, { value: string; label: string }[]> = {
  networkOut: [
    { value: 'open', label: 'open' },
    { value: 'ask', label: 'ask' },
    { value: 'closed', label: 'closed' },
  ],
  networkIn: [
    { value: 'open', label: 'open' },
    { value: 'closed', label: 'closed' },
  ],
  forwardEnvMode: [
    { value: 'off', label: 'off' },
    { value: 'allow', label: 'on: whitelist' },
    { value: 'deny', label: 'on: blacklist' },
  ],
  storage: [
    { value: 'local', label: 'local' },
    { value: 'project', label: 'project-tracked' },
  ],
};

export const HEIGHT = 'clamp(220px, calc(100vh - 620px), 520px)';

export const muted = { color: COLOR.muted } as const;
export const scroller = { flex: 1, 'min-height': '0', 'overflow-y': 'auto' } as const;
export const rowStyle = (selected: boolean) => ({
  display: 'flex',
  gap: '12px',
  padding: '4px',
  cursor: 'pointer',
  background: selected ? SELECTED : 'none',
});
