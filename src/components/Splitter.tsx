import { useCallback, useEffect, useRef, useState } from 'react';

type Props = {
  onResize: (delta: number) => void;
  onSetWidth: (width: number) => void;
  label: string;
  /** Current pane width in px, announced to assistive tech. */
  value: number;
  min: number;
  max: number;
  /** Double-click resets the pane to its default width. */
  onReset?: () => void;
};

/** Drag to resize the pane beside it. Keyboard arrows do the same job. */
export function Splitter({
  onResize,
  onSetWidth,
  label,
  value,
  min,
  max,
  onReset,
}: Props) {
  const dragging = useRef(false);
  const lastX = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      dragging.current = true;
      setIsDragging(true);
      lastX.current = event.clientX;
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging.current) return;
      const delta = event.clientX - lastX.current;
      lastX.current = event.clientX;
      if (delta !== 0) onResize(delta);
    },
    [onResize],
  );

  const stop = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  // While dragging, the whole body shows the resize cursor and refuses
  // text selection, so crossing panel boundaries never flickers.
  useEffect(() => {
    if (!isDragging) return;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = '';
    };
  }, [isDragging]);

  return (
    <div
      className={'splitter' + (isDragging ? ' dragging' : '')}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={() => onReset?.()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onResize(-16);
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          onResize(16);
        }
        if (event.key === 'Home') {
          event.preventDefault();
          onSetWidth(min);
        }
        if (event.key === 'End') {
          event.preventDefault();
          onSetWidth(max);
        }
      }}
    >
      {/* Canva-style three-dot grip: quiet until hovered, obvious when active. */}
      <span className="splitter-grip" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}
