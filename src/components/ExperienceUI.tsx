import { AnimatePresence, motion } from 'framer-motion';
import type { RefObject } from 'react';
import type { ButterflyPhase, CameraStatus, TrackerStatus, TrackingFrame } from '../types';
import { GestureGuide } from './GestureGuide';
import { TrackingIndicator } from './TrackingIndicator';

interface Props {
  camera: CameraStatus;
  tracker: TrackerStatus;
  phase: ButterflyPhase;
  /** Set when the butterfly itself cannot be shown. */
  sceneError: string | null;
  frame: RefObject<TrackingFrame>;
  calm: boolean;
  guide: boolean;
  /** False when hands cannot be tracked, so the guide would mislead. */
  guideFits: boolean;
  onGuide: () => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
}

const HOLD = 'Or press and hold anywhere to invite the butterfly.';

const TROUBLE: Partial<Record<CameraStatus, string>> = {
  denied: 'Your browser is blocking the camera. Allow it in the site settings, then try again.',
  missing: 'No camera found. Connect one, then try again.',
  busy: 'Another app is using the camera. Close it, then try again.',
  insecure: 'The camera only works over a secure https:// address.',
  failed: 'The camera could not start in this browser.',
};

function message({ camera, tracker, phase, sceneError }: Props): { line: string; note?: string } {
  if (sceneError) return { line: sceneError };
  if (phase !== 'flying' && phase !== 'takeoff') return { line: 'Hello, little friend.' };
  if (TROUBLE[camera]) return { line: TROUBLE[camera], note: HOLD };
  if (camera === 'requesting') return { line: 'Your browser is asking to use the camera.' };
  if (camera === 'live') {
    if (tracker === 'failed') return { line: 'Hand tracking could not start on this device.', note: HOLD };
    return { line: 'Bring your thumb and index finger together to invite the butterfly.' };
  }
  return { line: 'There is a butterfly in the room with you.', note: 'Video stays on this device. Nothing is recorded or sent.' };
}

const ease = [0.4, 0, 0.2, 1] as const;

export function ExperienceUI(props: Props) {
  const { camera, tracker, frame, calm, sceneError, guide, guideFits, onGuide, onStart, onStop, onRestart } = props;
  const { line, note } = message(props);
  const on = camera === 'live' || camera === 'requesting';
  const y = calm ? 0 : 10;

  return (
    <div className="ui">
      {guide && guideFits && <GestureGuide tracker={tracker} phase={props.phase} />}
      <header className="flex items-center justify-between">
        <h1 className="text-[22px] tracking-[-0.01em]">FlutterPlay</h1>
        <TrackingIndicator frame={frame} status={tracker} />
      </header>

      <footer className="ui-foot">
        <div className="ui-line" role="status" aria-atomic="true">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={line}
              initial={{ opacity: 0, y }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.6, ease } }}
              exit={{ opacity: 0, y: -y * 0.6, transition: { duration: 0.35, ease } }}
            >
              <p className="line">{line}</p>
              {note && <p className="mt-2 text-balance text-[16px]">{note}</p>}
            </motion.div>
          </AnimatePresence>
          {!on && !sceneError && camera !== 'insecure' && (
            <button type="button" className="invite" onClick={onStart}>
              {camera === 'idle' ? 'Open the camera' : 'Try again'}
            </button>
          )}
        </div>
        <div className="ui-actions">
          {guideFits && (
            <button type="button" className="quiet" aria-expanded={guide} onClick={onGuide}>
              {guide ? 'Hide guide' : 'Show guide'}
            </button>
          )}
          {on && (
            <button type="button" className="quiet" onClick={onStop}>
              Turn camera off
            </button>
          )}
          <button type="button" className="quiet" onClick={onRestart}>
            Start over
          </button>
        </div>
      </footer>
    </div>
  );
}
