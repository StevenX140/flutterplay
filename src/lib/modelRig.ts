import {
  AnimationClip, AnimationMixer, Box3, Group, LoopRepeat, Matrix4, Object3D, Quaternion, Vector3,
} from 'three';

/** The clip most likely to be wing flight. */
export function chooseClip(clips: AnimationClip[], preferred: string | null): AnimationClip | null {
  if (preferred) {
    const named = clips.find((c) => c.name === preferred);
    if (named) return named;
    console.warn(`FlutterPlay: no clip "${preferred}". Available: ${clips.map((c) => c.name).join(', ') || 'none'}`);
  }
  const moving = clips.filter((c) => c.duration > 0.05 && c.tracks.length > 0);
  return (
    moving.find((c) => /fly|flight|flap|wing|hover/i.test(c.name)) ??
    [...moving].sort((x, y) => y.duration - x.duration)[0] ??
    null
  );
}

export interface ModelFit {
  /** Multiply by this to get a wingspan of 1. */
  scale: number;
  /** Body centre in the rotated, unscaled model. */
  center: Vector3;
  /** Body centre to feet, as a fraction of wingspan. */
  foot: number;
  /** Clip time with the wings held highest, and how long they take to fall half way. */
  raised: number;
  halfFall: number;
}

/**
 * Measures an arbitrary butterfly by posing it through its clip: the widest
 * pose gives the wingspan, and the flattest one (wings level) gives the body's
 * height and the drop to its feet.
 */
export function fitModel(scene: Object3D, clip: AnimationClip | null, rotation: [number, number, number]): ModelFit {
  const parent = scene.parent;
  const holder = new Group();
  holder.rotation.set(...rotation);
  holder.add(scene);
  const mixer = new AnimationMixer(scene);
  const samples = clip ? 12 : 1;
  if (clip) mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();

  const all = new Box3(), box = new Box3(), flat = new Box3(), size = new Vector3();
  const tops: number[] = [];
  let span = 0, lowest = Infinity;
  for (let i = 0; i < samples; i++) {
    if (clip) mixer.setTime((clip.duration * i) / samples);
    holder.updateMatrixWorld(true);
    box.setFromObject(holder, true).getSize(size);
    all.union(box);
    tops.push(box.max.y);
    span = Math.max(span, size.x);
    if (size.y < lowest) {
      lowest = size.y;
      flat.copy(box);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  holder.remove(scene);
  parent?.add(scene);

  const top = Math.max(...tops), raisedAt = tops.indexOf(top), half = (top + Math.min(...tops)) / 2;
  let fall = 1;
  while (fall < samples / 2 && tops[(raisedAt + fall) % samples] > half) fall++;
  const step = (clip?.duration ?? 0) / samples;
  const wings = { raised: raisedAt * step, halfFall: fall * step };

  const center = all.getCenter(new Vector3());
  center.y = (flat.min.y + flat.max.y) / 2;
  if (!(span > 0) || !Number.isFinite(span)) return { scale: 1, center: new Vector3(), foot: 0.08, ...wings };
  return { scale: 1 / span, center, foot: (center.y - flat.min.y) / span, ...wings };
}

interface Hinge {
  node: Object3D;
  base: Matrix4;
  pivot: Vector3;
  axis: Vector3;
  side: number;
  lag: number;
}

/**
 * Used only when a model ships without a clip: hinges each wing node about the
 * body's long axis. Returns null if the wings are not separate nodes.
 */
export function createWingFallback(scene: Object3D, rotation: [number, number, number]) {
  const holder = new Group();
  holder.rotation.set(...rotation);
  const parent = scene.parent;
  holder.add(scene);
  holder.updateMatrixWorld(true);

  const found: Object3D[] = [];
  scene.traverse((o) => {
    if (!/wing/i.test(o.name)) return;
    for (let p = o.parent; p; p = p.parent) if (found.includes(p)) return;
    found.push(o);
  });
  const body = new Box3().setFromObject(holder, true).getCenter(new Vector3());
  const hinges: Hinge[] = [];
  for (const node of found) {
    const box = new Box3().setFromObject(node, true);
    if (box.isEmpty() || !node.parent) continue;
    const c = box.getCenter(new Vector3());
    const side = Math.sign(c.x - body.x);
    if (Math.abs(c.x - body.x) < (box.max.x - box.min.x) * 0.2) continue; // both wings in one mesh
    const toParent = new Matrix4().copy(node.parent.matrixWorld).invert();
    const pivot = new Vector3(side > 0 ? box.min.x : box.max.x, c.y, c.z).applyMatrix4(toParent);
    node.updateMatrix();
    hinges.push({
      node, base: node.matrix.clone(), pivot, side,
      axis: new Vector3(0, 0, 1).transformDirection(toParent),
      lag: /hind|rear|back|lower|bottom/i.test(node.name) ? 0.3 : 0,
    });
  }
  holder.remove(scene);
  parent?.add(scene);
  if (hinges.length < 2) return null;

  const m = new Matrix4(), q = new Quaternion(), t = new Matrix4();
  for (const h of hinges) h.node.matrixAutoUpdate = false;
  let phase = 0;
  return (dt: number, rate: number) => {
    phase += dt * rate * Math.PI * 2 * 2.4;
    for (const h of hinges) {
      const angle = h.side * (0.4 + 0.85 * Math.cos(phase - h.lag));
      m.makeTranslation(h.pivot).multiply(t.makeRotationFromQuaternion(q.setFromAxisAngle(h.axis, angle)));
      m.multiply(t.makeTranslation(-h.pivot.x, -h.pivot.y, -h.pivot.z)).multiply(h.base);
      h.node.matrix.copy(m);
      h.node.matrixWorldNeedsUpdate = true;
    }
  };
}
