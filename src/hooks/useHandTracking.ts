import { useEffect, useRef, useState, type RefObject } from 'react';
import { TRACKING, assetUrl } from '../config';
import type { Landmark } from '../types';
import type { FromWorker, ToWorker } from '../workers/hand.worker';

type OnFrame = (landmarks: Landmark[] | null, video: HTMLVideoElement, now: number) => void;

/**
 * Runs the Hand Landmarker in a worker, so inference never holds up the
 * butterfly. Frames are sent one at a time and capped at TRACKING.maxFps; a slow
 * device simply tracks less often. The worker starts the first time it is
 * `wanted` and is terminated, with its WASM memory, on unmount.
 */
export function useHandTracking(video: RefObject<HTMLVideoElement | null>, wanted: boolean, active: boolean, onFrame: OnFrame) {
  const [model, setModel] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const worker = useRef<Worker | null>(null);
  const [started, setStarted] = useState(false);
  if (wanted && !started) setStarted(true);

  useEffect(() => {
    if (!started) return;
    const w = new Worker(new URL('../workers/hand.worker.ts', import.meta.url), { type: 'module' });
    const fail = (reason: string) => {
      console.error('FlutterPlay: hand tracking stopped:', reason);
      setModel('failed');
    };
    w.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'ready') setModel('ready');
      if (data.type === 'failed') fail(data.reason);
    });
    w.addEventListener('error', (e) => fail(e.message));
    const load: ToWorker = {
      type: 'load',
      wasm: assetUrl(TRACKING.wasmPath),
      model: assetUrl(TRACKING.modelPath),
      delegates: TRACKING.delegates,
    };
    w.postMessage(load);
    worker.current = w;
    setModel('loading');
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, [started]);

  useEffect(() => {
    const v = video.current, w = worker.current;
    if (!active || model !== 'ready' || !v || !w) return;
    let handle = 0, last = 0, lastMedia = -1, busy = false, stopped = false;

    const receive = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type !== 'hand') return;
      busy = false;
      if (!stopped && v.videoWidth) onFrame(data.landmarks, v, data.now);
    };
    const tick = () => {
      handle = requestAnimationFrame(tick);
      const now = performance.now();
      if (busy || now - last < 1000 / TRACKING.maxFps - 4 || v.readyState < 2 || !v.videoWidth) return;
      if (v.currentTime === lastMedia) return; // no new camera frame yet
      last = now;
      lastMedia = v.currentTime;
      busy = true;
      const resizeHeight = Math.min(TRACKING.inputHeight, v.videoHeight);
      createImageBitmap(v, { resizeHeight, resizeWidth: Math.round((resizeHeight * v.videoWidth) / v.videoHeight) }).then(
        (image) => {
          if (stopped) return image.close();
          const frame: ToWorker = { type: 'frame', image, now };
          w.postMessage(frame, [image]);
        },
        () => {
          busy = false; // the video changed underneath; try the next frame
        },
      );
    };
    w.addEventListener('message', receive);
    tick();
    return () => {
      stopped = true;
      w.removeEventListener('message', receive);
      cancelAnimationFrame(handle);
    };
  }, [active, model, onFrame, video]);

  return model;
}
