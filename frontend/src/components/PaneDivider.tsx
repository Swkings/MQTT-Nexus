import { useRef } from 'react';
import type { usePanes } from '../hooks/usePanes';
import type { Pane } from './Toolbar';

interface PaneDividerProps {
  pane: Pane;
  panes: Pick<ReturnType<typeof usePanes>, 'widths' | 'resize'>;
}

export function PaneDivider({ pane, panes }: PaneDividerProps) {
  const start = useRef<number | null>(null);
  const { min, max, width } = panes.widths[pane];
  if (min === max) return null;

  return (
    <div
      className="nx-pane-divider"
      role="separator"
      aria-label={pane === 'brokers' ? 'Resize brokers' : 'Resize topic tree'}
      aria-controls={pane}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels`}
      title="Drag or use ← and → to resize. Double-click to reset."
      tabIndex={0}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        start.current = event.clientX - width;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (start.current !== null && event.currentTarget.hasPointerCapture(event.pointerId)) {
          panes.resize(pane, event.clientX - start.current);
        }
      }}
      onLostPointerCapture={() => { start.current = null; }}
      onDoubleClick={() => panes.resize(pane)}
      onKeyDown={event => {
        const next = { ArrowLeft: width - 12, ArrowRight: width + 12, Home: min, End: max }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        panes.resize(pane, next);
      }}
    />
  );
}
