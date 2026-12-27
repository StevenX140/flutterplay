import { useId } from 'react';
import handOpen from '../assets/hand-open.webp';
import handPinch from '../assets/hand-pinch.webp';
import type { ButterflyPhase, TrackerStatus } from '../types';

const STEPS = [
  { image: handOpen, motion: null, title: 'Show your hand', detail: 'Hold it up with the whole palm in view.' },
  { image: handPinch, motion: null, title: 'Pinch and hold', detail: 'Touch thumb to index finger. The butterfly comes to you.' },
  { image: handPinch, motion: 'sway', title: 'Move slowly', detail: 'Keep the pinch and it rides on your fingertip.' },
  { image: handOpen, motion: 'rise', title: 'Open your hand', detail: 'Let go and it flies away.' },
] as const;

/** Which step the visitor is on: -1 before the camera opens. */
function currentStep(tracker: TrackerStatus, phase: ButterflyPhase): number {
  if (phase === 'perched') return 2;
  if (phase === 'takeoff') return 3;
  if (phase !== 'flying' || tracker === 'tracking') return 1;
  return tracker === 'searching' ? 0 : -1;
}

export function GestureGuide({ tracker, phase }: { tracker: TrackerStatus; phase: ButterflyPhase }) {
  const now = currentStep(tracker, phase);
  const heading = useId();
  return (
    <aside className="guide" aria-labelledby={heading}>
      <h2 id={heading} className="sr-only">
        How to play
      </h2>
      <ol>
        {STEPS.map((step, i) => (
          <li key={step.title} className="step" aria-current={i === now ? 'step' : undefined}>
            <div className="step-text">
              <p className="step-title">{step.title}</p>
              <p className="step-detail">{step.detail}</p>
            </div>
            <span className="step-hand" data-motion={step.motion ?? undefined} aria-hidden>
              <img src={step.image} alt="" width="64" height="64" draggable={false} />
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
