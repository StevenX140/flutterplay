import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { PINCH } from '../config';
import { INDEX_TIP, OneEuro, PinchDetector, handSize, pinchRatio } from '../lib/gestureMath';
import type { Landmark, TrackingFrame } from '../types';

/** Turns raw landmarks into a smoothed fingertip and a stable pinch, written into `frame`. */
export function usePinchGesture(frame: RefObject<TrackingFrame>) {
  const lastSeen = useRef(0);
  const parts = useMemo(
    () => ({
      detector: new PinchDetector(PINCH),
      x: new OneEuro(),
      y: new OneEuro(),
      palm: new OneEuro(0.8, 1),
      ratio: new OneEuro(5, 4),
    }),
    [],
  );

  const update = useCallback(
    (landmarks: Landmark[] | null, video: HTMLVideoElement, now: number) => {
      const f = frame.current;
      f.videoWidth = video.videoWidth;
      f.videoHeight = video.videoHeight;
      f.hand = landmarks !== null;
      f.interval += (Math.min(now - lastSeen.current, 250) - f.interval) * 0.2;
      lastSeen.current = now;
      if (landmarks) {
        const aspect = video.videoWidth / video.videoHeight;
        const tip = landmarks[INDEX_TIP];
        f.palm = parts.palm.filter(handSize(landmarks, aspect), now);
        f.ratio = parts.ratio.filter(pinchRatio(landmarks, aspect), now);
        f.pinching = parts.detector.update(f.ratio, now);
        // As a pinch opens the finger straightens and swings away. Hold the perch
        // where it was until the release is certain, or the butterfly gets flung.
        if (f.pinching && f.ratio > PINCH.exit) {
          f.velocity.x = f.velocity.y = 0;
          parts.x.reset();
          parts.y.reset();
          f.seenAt = 0;
          return;
        }
        const { x, y } = f.tip, dt = now - f.seenAt;
        f.tip.x = parts.x.filter(tip.x, now);
        f.tip.y = parts.y.filter(tip.y, now);
        const fresh = dt > 0 && dt < 400;
        f.velocity.x = fresh ? f.velocity.x * 0.4 + ((f.tip.x - x) / dt) * 0.6 : 0;
        f.velocity.y = fresh ? f.velocity.y * 0.4 + ((f.tip.y - y) / dt) * 0.6 : 0;
        f.seenAt = now;
      } else {
        f.velocity.x = f.velocity.y = 0;
        f.pinching = parts.detector.update(null, now);
        if (!f.pinching) for (const p of [parts.x, parts.y, parts.palm, parts.ratio]) p.reset();
      }
    },
    [frame, parts],
  );

  const reset = useCallback(() => {
    for (const p of Object.values(parts)) p.reset();
    frame.current.hand = false;
    frame.current.pinching = false;
    frame.current.ratio = 1;
  }, [frame, parts]);

  return { update, reset };
}
