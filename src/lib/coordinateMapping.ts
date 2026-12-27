import type { Point } from '../types';

export interface Size {
  width: number;
  height: number;
}

/** Scale that `object-fit: cover` applies to the video. */
export const coverScale = (video: Size, viewport: Size) =>
  Math.max(viewport.width / video.width, viewport.height / video.height);

/** Normalised raw-video point to CSS pixels, through the cover crop and the selfie mirror. */
export function videoToViewport(p: Point, video: Size, viewport: Size, mirrored = true): Point {
  const s = coverScale(video, viewport);
  const x = (mirrored ? 1 - p.x : p.x) * video.width * s;
  return {
    x: x - (video.width * s - viewport.width) / 2,
    y: p.y * video.height * s - (video.height * s - viewport.height) / 2,
  };
}

/**
 * Where the fingertip probably is now, given that its reading is `age` ms old.
 * Ignores slow drift, so a still hand stays still, and never looks far ahead.
 */
export function leadPoint(tip: Point, velocity: Point, age: number): Point {
  const perSecond = Math.hypot(velocity.x, velocity.y) * 1000;
  const trust = Math.min(1, Math.max(0, (perSecond - 0.03) / 0.09));
  const ahead = Math.min(Math.max(age, 0), 220) * 0.85 * trust;
  return { x: tip.x + velocity.x * ahead, y: tip.y + velocity.y * ahead };
}

/** Half extents of the view at depth z, for a camera on the z axis looking down -z. */
export function viewHalfExtents(z: number, cameraZ: number, fovDeg: number, viewport: Size) {
  const halfHeight = Math.tan((fovDeg * Math.PI) / 360) * (cameraZ - z);
  return { halfWidth: (halfHeight * viewport.width) / viewport.height, halfHeight };
}

/** CSS pixels to world coordinates on the plane at depth z. */
export function viewportToWorld(p: Point, z: number, cameraZ: number, fovDeg: number, viewport: Size): Point {
  const { halfWidth, halfHeight } = viewHalfExtents(z, cameraZ, fovDeg, viewport);
  return {
    x: ((p.x / viewport.width) * 2 - 1) * halfWidth,
    y: (1 - (p.y / viewport.height) * 2) * halfHeight,
  };
}

/** Depth at which an object of `worldSize` covers `pixels` on screen. */
export function depthForApparentSize(worldSize: number, pixels: number, cameraZ: number, fovDeg: number, viewport: Size) {
  const distance = (worldSize * viewport.height) / (2 * Math.tan((fovDeg * Math.PI) / 360) * Math.max(pixels, 1));
  return cameraZ - distance;
}
