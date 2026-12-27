import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useHandTracking } from '../hooks/useHandTracking';
import { usePinchGesture } from '../hooks/usePinchGesture';
import type { CameraStatus, Landmark, TrackerStatus, TrackingFrame } from '../types';

interface Props {
  video: RefObject<HTMLVideoElement | null>;
  frame: RefObject<TrackingFrame>;
  camera: CameraStatus;
  /** Changes to clear every filter and start reading the hand afresh. */
  take: number;
  onStatus: (status: TrackerStatus) => void;
}

/** Headless: camera frames in, `frame` updated in place, React told only when the status changes. */
export function HandTracker({ video, frame, camera, take, onStatus }: Props) {
  const cameraLive = camera === 'live';
  const { update, reset } = usePinchGesture(frame);
  const last = useRef<TrackerStatus>('off');
  const report = useCallback(
    (status: TrackerStatus) => {
      if (status !== last.current) onStatus((last.current = status));
    },
    [onStatus],
  );

  const onFrame = useCallback(
    (landmarks: Landmark[] | null, v: HTMLVideoElement, now: number) => {
      update(landmarks, v, now);
      report(landmarks ? 'tracking' : 'searching');
    },
    [update, report],
  );
  const model = useHandTracking(video, cameraLive || camera === 'requesting', cameraLive, onFrame);

  useEffect(() => {
    if (!cameraLive) {
      reset();
      report('off');
    } else if (model === 'failed') {
      reset();
      report('failed');
    } else if (model !== 'ready') report('loading');
  }, [cameraLive, model, reset, report]);
  useEffect(() => reset(), [take, reset]);

  return null;
}
