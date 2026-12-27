import { useReducedMotion } from 'framer-motion';
import { Suspense, lazy, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CameraBackground } from './components/CameraBackground';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExperienceUI } from './components/ExperienceUI';
import { HandTracker } from './components/HandTracker';
import { useCamera } from './hooks/useCamera';
import { createTrackingFrame, type ButterflyPhase, type TrackerStatus } from './types';

const ButterflyScene = lazy(() => import('./components/ButterflyScene'));

const NO_WEBGL = 'This browser cannot draw the butterfly. Turn on hardware acceleration, then reload.';
const NO_MODEL = 'The butterfly could not be loaded. Reload to try again.';

const hasWebGL = () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
};

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}

export default function App() {
  const { video, status: camera, start, stop } = useCamera();
  const frame = useRef(createTrackingFrame());
  const [tracker, setTracker] = useState<TrackerStatus>('off');
  const [phase, setPhase] = useState<ButterflyPhase>('flying');
  const [take, setTake] = useState(0);
  const [sceneError, setSceneError] = useState<string | null>(() => (hasWebGL() ? null : NO_WEBGL));
  const calm = useReducedMotion() ?? false;
  const [guide, setGuide] = useState(true);
  const wide = useMediaQuery('(min-width: 861px)');
  const handsPossible = ['idle', 'requesting', 'live'].includes(camera) && tracker !== 'failed';
  const guideFits = !sceneError && handsPossible;

  const onSceneError = useCallback((error: Error) => {
    console.error('FlutterPlay: scene failed', error);
    setSceneError(/webgl/i.test(error.message) ? NO_WEBGL : NO_MODEL);
  }, []);
  // Unmounting after another failure also drops the context; keep the first reason.
  const onContextLost = useCallback(() => setSceneError((first) => first ?? NO_WEBGL), []);

  // Without hand tracking, press and hold stands in for the pinch.
  const byPointer = camera !== 'live' || tracker === 'failed';
  useEffect(() => {
    if (!byPointer) return;
    const f = frame.current;
    const hold = (e: PointerEvent) => {
      if ((e.target as Element).closest?.('button')) return;
      f.pointer = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (f.pointer) f.pointer = { x: e.clientX, y: e.clientY };
    };
    const release = () => {
      f.pointer = null;
    };
    window.addEventListener('pointerdown', hold);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('pointerdown', hold);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
  }, [byPointer]);

  return (
    <main className="stage">
      <CameraBackground video={video} live={camera === 'live'} />
      {!sceneError && (
        <ErrorBoundary onError={onSceneError}>
          <Suspense fallback={null}>
            <ButterflyScene tracking={frame} video={video} calm={calm} guideWidth={guide && guideFits && wide ? 330 : 0} take={take} onPhase={setPhase} onContextLost={onContextLost} />
          </Suspense>
        </ErrorBoundary>
      )}
      <HandTracker video={video} frame={frame} camera={camera} take={take} onStatus={setTracker} />
      <ExperienceUI
        camera={camera}
        tracker={tracker}
        phase={phase}
        sceneError={sceneError}
        frame={frame}
        calm={calm}
        guide={guide}
        guideFits={guideFits}
        onGuide={() => setGuide((g) => !g)}
        onStart={start}
        onStop={stop}
        onRestart={() => setTake((n) => n + 1)}
      />
    </main>
  );
}
