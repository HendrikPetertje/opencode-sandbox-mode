import { VALUE_TONE } from '../shared/view.ts';

/** The Rosé Pine names the shared tones use, as the desktop's semantic color tokens. */
export const TONE = {
  love: 'status-danger',
  gold: 'status-warning',
  foam: 'status-success',
  iris: 'status-info',
  muted: 'text-weak',
} as const satisfies Record<string, SemanticToken>;

export const VALUE_COLOR: Record<string, SemanticToken> = Object.fromEntries(
  Object.entries(VALUE_TONE).map(([value, tone]) => [value, TONE[tone]]),
);

export const ASK_CHOICES = [
  { choice: 'allow', label: 'Allow once', variant: 'contrast' },
  { choice: 'reject', label: 'Reject once', variant: 'neutral' },
  { choice: 'whitelist', label: 'Always allow', variant: 'ghost' },
  { choice: 'blacklist', label: 'Always block', variant: 'danger' },
] as const satisfies readonly { choice: string; label: string; variant: ButtonVariant }[];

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
