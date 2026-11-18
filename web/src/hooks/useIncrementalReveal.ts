import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** How close to the end of the list counts as "about to be needed". */
const REVEAL_MARGIN_PX = 500;
/** Upper bound on how often scrolling re-measures the sentinel. */
const CHECK_THROTTLE_MS = 60;

/**
 * Render a long list in growing chunks.
 *
 * Building thousands of rows (or a whole book's paragraphs) up front costs both
 * a long first paint and a large permanent DOM. This reveals a chunk at a time
 * and grows as the end of the list comes into reach.
 *
 * It deliberately avoids relying on IntersectionObserver or requestAnimationFrame
 * as the only trigger: an element root is clipped by the window, and a hidden or
 * throttled document delivers neither. The dependable path is a direct geometry
 * check driven by scroll events and by every reveal step.
 */
export function useIncrementalReveal(
  total: number,
  chunkSize: number,
  scrollRootRef: RefObject<HTMLElement | null>,
  sentinelRef: RefObject<HTMLElement | null>,
) {
  const [visible, setVisible] = useState(chunkSize);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => setVisible(chunkSize), [chunkSize]);

  /** Force at least `count` items to be rendered (e.g. to scroll to a match). */
  const revealAtLeast = useCallback(
    (count: number) => setVisible(n => Math.min(Math.max(n, count), Math.max(total, chunkSize))),
    [total, chunkSize]
  );

  useEffect(() => {
    if (visible >= total) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const root = scrollRootRef.current;

    const check = () => {
      const rect = sentinel.getBoundingClientRect();
      const nearViewport = rect.top < window.innerHeight + REVEAL_MARGIN_PX;
      const nearRootEnd = root
        ? root.scrollTop + root.clientHeight >= root.scrollHeight - REVEAL_MARGIN_PX
        : false;
      if (nearViewport || nearRootEnd) {
        setVisible(n => Math.min(n + chunkSize, total));
      }
    };

    const schedule = () => {
      if (timerRef.current !== null) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        check();
      }, CHECK_THROTTLE_MS);
    };

    // Immediate and synchronous: the list may already be scrolled to its end,
    // in which case no further scroll event would ever arrive.
    check();

    // A bonus trigger where it works; never the only one.
    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          if (entries.some(e => e.isIntersecting)) schedule();
        }, { rootMargin: `${REVEAL_MARGIN_PX}px` })
      : null;
    observer?.observe(sentinel);

    root?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      observer?.disconnect();
      root?.removeEventListener('scroll', schedule);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [visible, total, chunkSize, scrollRootRef, sentinelRef]);

  return { visible, reset, revealAtLeast };
}
