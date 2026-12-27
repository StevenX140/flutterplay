/** Everything worth tuning lives here. */

/** Resolves a file in public/ against wherever the app is hosted. */
export const assetUrl = (path: string) =>
  new URL(import.meta.env.BASE_URL + path, document.baseURI).href;

export const MODEL = {
  path: 'models/butterfly.glb',
  /** Euler radians that turn the model so its head faces +Z and its back faces +Y. Check with ?align */
  rotation: [0, 0, 0] as [number, number, number],
  /** Fine scale on top of the automatic wingspan normalisation. */
  scale: 1,
  /** Name of the wing clip. null picks one that looks like flight, else the longest. */
  clip: null as string | null,
  /** Multiplies the clip's authored speed in ordinary flight. */
  playbackRate: 0.62,
  /** Body centre to feet, as a fraction of wingspan. null measures it from the model. */
  footClearance: null as number | null,
};

export const PINCH = {
  /** Thumb-to-index distance divided by hand size. */
  enter: 0.3,
  /** Must open past this to let go: the gap between the two is the hysteresis. */
  exit: 0.46,
  enterHoldMs: 70,
  exitHoldMs: 130,
  /** Keep the last state this long when the hand drops out of view. */
  lostGraceMs: 450,
};

export const TRACKING = {
  maxFps: 30,
  /** Frames are scaled to this height before inference. */
  inputHeight: 360,
  /**
   * Tried in order. CPU starts in about a second and leaves the GPU to the
   * butterfly; GPU infers faster but compiles shaders for several seconds first.
   */
  delegates: ['CPU', 'GPU'] as ('CPU' | 'GPU')[],
  modelPath: 'mediapipe/hand_landmarker.task',
  wasmPath: 'mediapipe/wasm',
};

export const BUTTERFLY = {
  /** Wingspan in flight; the view is about 6.3 units tall. */
  wingspan: 1.3,
  /** Wingspan at rest, in palm lengths. A real monarch is close to 1. */
  spanPerPalm: 0.95,
};

export const CAMERA = { fov: 35, z: 10 };
