import ui from '@opencode/ui';
import { TONE } from './theme.ts';

/** One row of a table: the title and a wrapped description on the left, a value and buttons on the right. */
export interface RowSpec {
  key: string;
  title: string;
  titleColor?: SemanticToken;
  mono?: boolean;
  description?: string;
  value?: string;
  valueColor?: SemanticToken;
  /** The whole row is the button when this is set. */
  onPress?: () => void;
  trailing?: UiNode[];
}

/** A bordered, rounded card of rows with a hairline between them; the whole row is clickable and highlights on hover. */
export function table(rows: RowSpec[]): UiNode {
  return ui.frame(
    { direction: 'col', border: 'border-weak', radius: 6, clip: true },
    rows.map((spec, index) =>
      ui.frame(
        {
          direction: 'row',
          key: spec.key,
          px: 8,
          py: 6,
          gap: 8,
          align: 'center',
          hover: spec.onPress ? 'surface-hover' : undefined,
          border: 'border-weak',
          borderSides: [index === 0 ? 0 : 1, 0, 0, 0],
          onPress: spec.onPress,
        },
        [
          ui.col({ grow: 1, shrink: true, minW: 0 }, [
            ui.text(spec.title, {
              color: spec.titleColor,
              mono: spec.mono,
              wrap: true,
              w: 'full',
            }),
            ...(spec.description
              ? [ui.text(spec.description, { color: TONE.muted, size: 12, wrap: true, w: 'full' })]
              : []),
          ]),
          ...(spec.value !== undefined
            ? [
                ui.text(spec.value, {
                  weight: 'semibold',
                  noWrap: true,
                  truncate: true,
                  maxW: 260,
                  color: spec.valueColor,
                }),
              ]
            : []),
          ...(spec.trailing ?? []),
        ],
      ),
    ),
  );
}

/** A screen's title line: bold 18 pt, with a muted line under it. */
export const heading = (title: string, description?: string): UiNode =>
  ui.col({ gap: 2 }, [
    ui.text(title, { weight: 'bold', size: 18 }),
    ...(description ? [ui.text(description, { color: TONE.muted, size: 12, wrap: true })] : []),
  ]);
