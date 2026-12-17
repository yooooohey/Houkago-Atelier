import {useEffect, useRef, useState} from 'react';

interface SwipeOptions {
  onSwipeRight: () => void; // 右フリックで戻る
  onSwipeLeft: () => void;  // 左フリックで進む
  disabled?: boolean;
}

export function useSwipeNavigation({onSwipeRight, onSwipeLeft, disabled}: SwipeOptions) {
  const startRef = useRef<{x: number; y: number; t: number} | null>(null);
  const [flickHint, setFlickHint] = useState<'back' | 'forward' | null>(null);

  useEffect(() => {
    if (disabled) return;

    const isIgnoredTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest('input, textarea, select, canvas, [data-no-swipe="true"]'),
      );
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isIgnoredTarget(e.target)) {
        startRef.current = null;
        return;
      }
      const touch = e.touches[0];
      startRef.current = {x: touch.clientX, y: touch.clientY, t: Date.now()};
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const start = startRef.current;
      startRef.current = null;
      if (!start || e.changedTouches.length !== 1) return;

      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const dt = Date.now() - start.t;

      // Require deliberate quick horizontal flick without accidental vertical scroll trigger
      if (dt < 550 && Math.abs(dx) >= 72 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx > 0) {
          setFlickHint('back');
          onSwipeRight();
        } else {
          setFlickHint('forward');
          onSwipeLeft();
        }
        window.setTimeout(() => setFlickHint(null), 450);
      }
    };

    window.addEventListener('touchstart', handleTouchStart, {passive: true});
    window.addEventListener('touchend', handleTouchEnd, {passive: true});
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [onSwipeRight, onSwipeLeft, disabled]);

  return {flickHint};
}
