import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface DragBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface UseMarqueeSelectionOptions {
  containerRef: React.RefObject<HTMLElement | null>;
  onClearSelection?: () => void;
  onSelectMultiple?: (paths: string[]) => void;
  ignoreSelector?: string;
}

export function useMarqueeSelection({
  containerRef,
  onClearSelection,
  onSelectMultiple,
  ignoreSelector = '[data-item-path], input, button, textarea, thead, th',
}: UseMarqueeSelectionOptions) {
  const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const isDraggingRef = useRef(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const onSelectMultipleRef = useRef(onSelectMultiple);
  onSelectMultipleRef.current = onSelectMultiple;

  const stopListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopListenersRef.current?.();
    };
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || !containerRef.current) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && targetEl.closest(ignoreSelector)) return;

      const container = containerRef.current;
      const rect = container.getBoundingClientRect();
      // Ignore clicks on native scrollbars
      if (e.clientX - rect.left > container.clientWidth || e.clientY - rect.top > container.clientHeight) {
        return;
      }

      const startX = e.clientX - rect.left + container.scrollLeft;
      const startY = e.clientY - rect.top + container.scrollTop;

      isDraggingRef.current = true;
      startRef.current = { x: startX, y: startY };
      setDragBox({ x1: startX, y1: startY, x2: startX, y2: startY });

      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
        onClearSelection?.();
      }

      const onWindowMouseMove = (ev: MouseEvent) => {
        if (!isDraggingRef.current || !containerRef.current || !startRef.current) return;
        const c = containerRef.current;
        const r = c.getBoundingClientRect();
        const currentX = ev.clientX - r.left + c.scrollLeft;
        const currentY = ev.clientY - r.top + c.scrollTop;

        const sx = startRef.current.x;
        const sy = startRef.current.y;
        setDragBox({ x1: sx, y1: sy, x2: currentX, y2: currentY });

        if ((Math.abs(currentX - sx) > 4 || Math.abs(currentY - sy) > 4) && onSelectMultipleRef.current) {
          const boxX1 = Math.min(sx, currentX);
          const boxX2 = Math.max(sx, currentX);
          const boxY1 = Math.min(sy, currentY);
          const boxY2 = Math.max(sy, currentY);

          const els = c.querySelectorAll<HTMLElement>('[data-item-path]');
          const matched: string[] = [];
          els.forEach(el => {
            const elRect = el.getBoundingClientRect();
            const cLeft = elRect.left - r.left + c.scrollLeft;
            const cTop = elRect.top - r.top + c.scrollTop;
            const cRight = cLeft + elRect.width;
            const cBottom = cTop + elRect.height;

            if (boxX1 <= cRight && boxX2 >= cLeft && boxY1 <= cBottom && boxY2 >= cTop) {
              const p = el.getAttribute('data-item-path');
              if (p) matched.push(p);
            }
          });
          onSelectMultipleRef.current(matched);
        }
      };

      const cleanup = () => {
        isDraggingRef.current = false;
        startRef.current = null;
        setDragBox(null);
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', cleanup);
        stopListenersRef.current = null;
      };

      stopListenersRef.current?.();
      stopListenersRef.current = cleanup;
      window.addEventListener('mousemove', onWindowMouseMove);
      window.addEventListener('mouseup', cleanup);
    },
    [containerRef, ignoreSelector, onClearSelection]
  );

  return { dragBox, handleMouseDown };
}
