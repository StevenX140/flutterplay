import { AnimationClip, BoxGeometry, Group, Mesh, NumberKeyframeTrack, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { chooseClip, createWingFallback, fitModel } from './modelRig';

const butterfly = () => {
  const scene = new Group();
  const add = (name: string, w: number, h: number, d: number, x: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d).translate(x, 0, 0));
    m.name = name;
    scene.add(m);
    return m;
  };
  add('Body', 1, 1, 4, 0);
  return { scene, left: add('Wing_L', 4, 0.1, 3, 2.5), right: add('Wing_R', 4, 0.1, 3, -2.5) };
};

describe('model rig', () => {
  it('normalises any size to a wingspan of 1', () => {
    const { scene } = butterfly();
    scene.scale.setScalar(37);
    const fit = fitModel(scene, null, [0, 0, 0]);
    expect(fit.scale * 9 * 37).toBeCloseTo(1);
    expect(fit.foot).toBeCloseTo(0.5 / 9);
  });
  it('prefers a flight clip', () => {
    const track = new NumberKeyframeTrack('.x', [0, 5], [0, 1]);
    const clips = [new AnimationClip('Idle', 5, [track]), new AnimationClip('Armature|Fly', 1, [track])];
    expect(chooseClip(clips, null)?.name).toBe('Armature|Fly');
    expect(chooseClip([], null)).toBeNull();
  });
  it('flaps separate wing nodes about the body, mirrored, when there is no clip', () => {
    const { scene, left, right } = butterfly();
    const flap = createWingFallback(scene, [0, 0, 0])!;
    const tip = (m: Mesh, x: number) => new Vector3(x, 0, 0).applyMatrix4(m.matrix);
    const heights: number[] = [];
    for (let i = 0; i < 60; i++) {
      flap(1 / 60, 1);
      expect(tip(left, 4.5).y).toBeCloseTo(tip(right, -4.5).y);
      expect(tip(left, 0.5).y).toBeCloseTo(0); // hinge stays on the body
      heights.push(tip(left, 4.5).y);
    }
    expect(Math.max(...heights)).toBeGreaterThan(3);
    expect(Math.min(...heights)).toBeLessThan(-1);
  });
  it('declines a model whose wings are one mesh', () => {
    const scene = new Group();
    const wings = new Mesh(new BoxGeometry(8, 0.1, 3));
    wings.name = 'Wings';
    scene.add(wings);
    expect(createWingFallback(scene, [0, 0, 0])).toBeNull();
  });
});
