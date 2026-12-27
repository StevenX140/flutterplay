export interface Point {
  x: number;
  y: number;
}

export interface Landmark extends Point {
  z: number;
}

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'denied'
  | 'missing'
  | 'busy'
  | 'insecure'
  | 'failed';

export type TrackerStatus = 'off' | 'loading' | 'searching' | 'tracking' | 'failed';

export type ButterflyPhase =
  | 'flying'
  | 'noticing'
  | 'approaching'
  | 'landing'
  | 'perched'
  | 'takeoff';

/**
 * High-frequency tracking data. One mutable instance is written by the hand
 * tracker and read by the render loop, so it never goes through React state.
 */
export interface TrackingFrame {
  hand: boolean;
  pinching: boolean;
  /** Index fingertip, normalised to the raw (unmirrored) video. */
  tip: Point;
  /** Fingertip speed per ms, and when the frame behind `tip` was captured. */
  velocity: Point;
  seenAt: number;
  /** Hand size as a fraction of video height. */
  palm: number;
  /** Thumb-to-index distance over hand size. */
  ratio: number;
  /** Smoothed time between hand readings, in ms. */
  interval: number;
  videoWidth: number;
  videoHeight: number;
  /** Press-and-hold stand-in for the pinch when there is no camera, in CSS pixels. */
  pointer: Point | null;
}

export const createTrackingFrame = (): TrackingFrame => ({
  hand: false,
  pinching: false,
  tip: { x: 0.5, y: 0.5 },
  velocity: { x: 0, y: 0 },
  seenAt: 0,
  palm: 0.22,
  ratio: 1,
  interval: 33,
  videoWidth: 1280,
  videoHeight: 720,
  pointer: null,
});
