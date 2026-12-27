import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PINCH } from '../config';
import type { Landmark } from '../types';
import { ButterflyMotion, type MotionInput } from './butterflyMotion';
import { depthForApparentSize, leadPoint, videoToViewport, viewportToWorld } from './coordinateMapping';
import { OneEuro, PinchDetector, pinchRatio } from './gestureMath';

const hand = (gap: number, scale = 1): Landmark[] => {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const at = (i: number, x: number, y: number) => (lm[i] = { x: 0.5 + x * scale, y: 0.5 + y * scale, z: 0 });
  at(0, 0, 0.2); at(9, 0, 0); at(5, 0.03, 0); at(17, -0.05, 0.02);
  at(8, 0.05, -0.1); at(4, 0.05 + gap, -0.1);
  return lm;
};

describe('pinch', () => {
  it('ratio does not depend on distance from the camera', () => {
    expect(pinchRatio(hand(0.05), 16 / 9)).toBeCloseTo(pinchRatio(hand(0.05, 0.4), 16 / 9), 6);
  });
  it('needs a held pinch, ignores the hysteresis band, and needs a held release', () => {
    const d = new PinchDetector(PINCH);
    const mid = (PINCH.enter + PINCH.exit) / 2;
    expect(d.update(0.1, 0)).toBe(false);
    expect(d.update(0.1, 100)).toBe(true);
    for (let t = 133; t < 1000; t += 33) expect(d.update(mid + 0.05 * Math.sin(t), t)).toBe(true);
    expect(d.update(0.9, 1000)).toBe(true);
    expect(d.update(0.1, 1033)).toBe(true); // a single bad frame does not release
    d.update(0.9, 1066);
    expect(d.update(0.9, 1210)).toBe(false);
    expect(d.update(mid, 1500)).toBe(false);
  });
  it('survives a short dropout but not a long one', () => {
    const d = new PinchDetector(PINCH);
    d.update(0.1, 0);
    d.update(0.1, 100);
    expect(d.update(null, 300)).toBe(true);
    expect(d.update(null, 700)).toBe(false);
  });
  it('one euro filter reduces jitter and converges', () => {
    const f = new OneEuro();
    let out = 0;
    for (let i = 0; i < 60; i++) out = f.filter(0.5 + (i % 2 ? 0.004 : -0.004), i * 33);
    expect(Math.abs(out - 0.5)).toBeLessThan(0.002);
    for (let i = 60; i < 90; i++) out = f.filter(0.8, i * 33);
    expect(out).toBeCloseTo(0.8, 2);
  });
});

describe('coordinates', () => {
  const video = { width: 1280, height: 720 };
  it('mirrors and accounts for the cover crop', () => {
    expect(videoToViewport({ x: 0.25, y: 0.5 }, video, { width: 1280, height: 720 })).toEqual({ x: 960, y: 360 });
    const phone = { width: 390, height: 844 };
    const c = videoToViewport({ x: 0.5, y: 0.5 }, video, phone);
    expect(c.x).toBeCloseTo(195);
    expect(c.y).toBeCloseTo(422);
    expect(videoToViewport({ x: 0.4, y: 0 }, video, phone).x).toBeCloseTo(195 + 0.1 * 1280 * (844 / 720));
  });
  it('leads a moving finger but not a still or stale one', () => {
    const tip = { x: 0.5, y: 0.5 };
    expect(leadPoint(tip, { x: 0.00002, y: 0 }, 150).x).toBe(0.5);
    expect(leadPoint(tip, { x: 0.0002, y: 0 }, 100).x).toBeCloseTo(0.517);
    expect(leadPoint(tip, { x: 0.0002, y: 0 }, 5000).x).toBeLessThan(0.54);
  });
  it('maps corners onto the view frustum and sizes by depth', () => {
    const v = { width: 1600, height: 900 };
    const p = viewportToWorld({ x: 1600, y: 0 }, 0, 10, 35, v);
    expect(p.y).toBeCloseTo(Math.tan((35 * Math.PI) / 360) * 10);
    expect(p.x / p.y).toBeCloseTo(16 / 9);
    const z = depthForApparentSize(2 * p.y, 900, 10, 35, v);
    expect(z).toBeCloseTo(0);
  });
});

const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const simulate = (seed: number, calm = false, halfWidth = 5.6) => {
  const motion = new ButterflyMotion(seeded(seed));
  const input: MotionInput = { dt: 1 / 60, halfWidth, halfHeight: 3.15, cameraZ: 10, rightLimit: 0.74, size: Math.min(1.3, halfWidth * 1.05), foot: 0.11, follow: 26, invited: false, perch: new Vector3(1, -0.5, 0.4), calm };
  let fastest = 0;
  const run = (seconds: number, each?: (t: number) => void) => {
    for (let t = 0; t < seconds; t += input.dt) {
      each?.(t);
      const before = motion.position.clone(), began = motion.phase !== 'flying' || before.lengthSq() > 0;
      motion.update(input);
      if (began) fastest = Math.max(fastest, motion.position.distanceTo(before) / input.dt);
    }
  };
  return { motion, input, run, fastest: () => fastest };
};

describe('butterfly', () => {
  for (const seed of [1, 22, 333, 4444]) for (const calm of [false, true]) {
    it(`comes, stays and leaves without a jump (seed ${seed}${calm ? ', calm' : ''})`, () => {
      const { motion, input, run, fastest } = simulate(seed, calm);
      run(20);
      expect(motion.phase).toBe('flying');
      input.invited = true;
      const start = motion.position.clone();
      run(1 / 60);
      expect(motion.position.distanceTo(start)).toBeLessThan(0.08);
      run(calm ? 16 : 9);
      expect(motion.phase).toBe('perched');
      expect(motion.contact).toBeGreaterThan(0.95);
      expect(motion.effort).toBeLessThan(0.6);
      const x = input.perch.x;
      run(4, (t) => { input.perch.x = x + Math.sin(t * 1.5); }); // carried on a moving finger
      expect(motion.phase).toBe('perched');
      expect(Math.abs(motion.position.x - input.perch.x)).toBeLessThan(0.12);
      input.invited = false;
      run(0.2);
      expect(motion.phase).toBe('takeoff');
      run(2);
      expect(motion.phase).toBe('flying');
      expect(fastest()).toBeLessThan(7);
      expect(motion.position.toArray().every(Number.isFinite)).toBe(true);
    });
  }
  it('stays in view for five minutes, on desktop and phone', () => {
    for (const halfWidth of [5.6, 1.45]) {
      const { motion, input, run } = simulate(9, false, halfWidth);
      run(6);
      let out = 0, n = 0;
      run(300, () => {
        const k = (10 - motion.position.z) / 10;
        n++;
        if (Math.abs(motion.position.x) > input.halfWidth * k || Math.abs(motion.position.y) > input.halfHeight * k) out++;
      });
      expect(out / n).toBeLessThan(0.01);
    }
  });
  it('keeps clear of the guide', () => {
    const { motion, input, run } = simulate(11);
    input.rightLimit = 0.2;
    run(8);
    let over = 0, n = 0;
    run(200, () => { n++; if (motion.position.x / ((10 - motion.position.z) / 10) + input.size / 2 > input.halfWidth * 0.47) over++; });
    expect(over / n).toBeLessThan(0.12);
  });
  it('follows through the air, without teleporting, when the hand jumps', () => {
    const { motion, input, run, fastest } = simulate(5);
    input.invited = true;
    run(10);
    expect(motion.phase).toBe('perched');
    input.perch.set(-4, 1.5, 0.4);
    run(0.1);
    expect(motion.phase).toBe('approaching');
    run(8);
    expect(motion.phase).toBe('perched');
    expect(fastest()).toBeLessThan(7);
  });
});
