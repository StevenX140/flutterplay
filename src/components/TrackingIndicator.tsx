import { useEffect, useRef, type RefObject } from 'react';
import type { TrackerStatus, TrackingFrame } from '../types';

const LABEL: Record<TrackerStatus, string> = {
  off: 'Camera off',
  loading: 'Getting ready',
  searching: 'Looking for your hand',
  tracking: 'I see your hand',
  failed: 'Hand tracking unavailable',
};

/** Two dots standing for thumb and fingertip. They close up as yours do. */
export function TrackingIndicator({ frame, status }: { frame: RefObject<TrackingFrame>; status: TrackerStatus }) {
  const thumb = useRef<SVGCircleElement>(null);
  const index = useRef<SVGCircleElement>(null);

  useEffect(() => {
    let handle = 0, gap = 9;
    const draw = () => {
      handle = requestAnimationFrame(draw);
      const f = frame.current;
      const target = f.hand ? 3 + 8 * Math.min(1, Math.max(0, (f.ratio - 0.2) / 0.9)) : 9;
      if (Math.abs(target - gap) < 0.01) return;
      gap += (target - gap) * 0.25;
      thumb.current?.setAttribute('transform', `translate(${(16 - gap).toFixed(2)} 0)`);
      index.current?.setAttribute('transform', `translate(${(16 + gap).toFixed(2)} 0)`);
    };
    draw();
    return () => cancelAnimationFrame(handle);
  }, [frame]);

  return (
    <div className="flex items-center gap-2.5 text-[15px]">
      <span className="hidden sm:inline">{LABEL[status]}</span>
      <span className="sr-only sm:hidden">{LABEL[status]}</span>
      <svg viewBox="0 0 32 12" className="indicator" data-status={status} aria-hidden>
        <circle ref={thumb} transform="translate(7 0)" cy="6" r="3" />
        <circle ref={index} transform="translate(25 0)" cy="6" r="3" />
      </svg>
    </div>
  );
}
