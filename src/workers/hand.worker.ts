import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark } from '../types';

export type Delegate = 'CPU' | 'GPU';
export type ToWorker =
  | { type: 'load'; wasm: string; model: string; delegates: Delegate[] }
  | { type: 'frame'; image: ImageBitmap; now: number };
export type FromWorker =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'failed'; reason: string }
  | { type: 'hand'; landmarks: Landmark[] | null; now: number };

const reply = (message: FromWorker) => postMessage(message);
let landmarker: HandLandmarker | null = null;
let failures = 0;

async function load(message: Extract<ToWorker, { type: 'load' }>) {
  let reason: unknown;
  for (const delegate of message.delegates) {
    try {
      landmarker = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(message.wasm, true), {
        baseOptions: { modelAssetPath: message.model, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
      // The first inference compiles everything; do it before announcing readiness.
      landmarker.detectForVideo(new ImageData(320, 180), performance.now());
      return reply({ type: 'ready', delegate });
    } catch (error) {
      reason = error;
      landmarker?.close();
      landmarker = null;
    }
  }
  reply({ type: 'failed', reason: String(reason) });
}

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') return void load(data);
  let landmarks: Landmark[] | null = null;
  try {
    // The worker's own clock keeps timestamps increasing across restarts.
    landmarks = landmarker?.detectForVideo(data.image, performance.now()).landmarks[0] ?? null;
    failures = 0;
  } catch (error) {
    if (++failures === 10) reply({ type: 'failed', reason: String(error) });
  }
  data.image.close();
  reply({ type: 'hand', landmarks, now: data.now });
});
