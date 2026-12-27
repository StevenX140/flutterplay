import { useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Mesh, type Group, type Material, type Texture } from 'three';
import { MODEL, assetUrl } from '../config';
import { chooseClip, createWingFallback, fitModel, type ModelFit } from '../lib/modelRig';

const url = assetUrl(MODEL.path);

interface Props {
  /** Wing rate, 1 being ordinary flight. Read every frame. */
  effort: RefObject<number>;
  /** True while standing: the wings are held up and only opened and closed. */
  resting?: RefObject<boolean>;
  onFit: (fit: ModelFit) => void;
}

/** The GLB, normalised to a wingspan of 1 with its body at the origin, head +Z, back +Y. */
export function ButterflyModel({ effort, resting, onFit }: Props) {
  const { scene, animations } = useGLTF(url);
  const root = useRef<Group>(null);
  const breath = useRef(0);
  const { clip, fit, fallback } = useMemo(() => {
    const clip = chooseClip(animations, MODEL.clip);
    return {
      clip,
      fit: fitModel(scene, clip, MODEL.rotation),
      fallback: clip ? null : createWingFallback(scene, MODEL.rotation),
    };
  }, [scene, animations]);
  const { actions } = useAnimations(animations, root);

  useEffect(() => onFit(fit), [fit, onFit]);

  useEffect(() => {
    if (!clip) {
      if (!fallback) console.warn('FlutterPlay: this model has no wing clip and no separate wing nodes, so its wings stay still.');
      return;
    }
    const action = actions[clip.name];
    action?.reset().play();
    return () => void action?.stop();
  }, [actions, clip, fallback]);

  useEffect(() => {
    scene.traverse((o) => {
      o.frustumCulled = false; // skinned bounds do not follow the pose
    });
    return () => {
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        for (const material of [o.material].flat() as Material[]) {
          for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
          material.dispose();
        }
      });
    };
  }, [scene]);

  useFrame((_, dt) => {
    const rate = effort.current * MODEL.playbackRate;
    const action = clip && actions[clip.name];
    if (!action || !clip) {
      fallback?.(Math.min(dt, 0.05), rate);
    } else if (resting?.current) {
      // Ease along the clip to the raised pose, then drift open and closed around it.
      breath.current += dt * effort.current * 9;
      const length = clip.duration;
      const goal = fit.raised + fit.halfFall * 0.5 * (1 - Math.cos(breath.current));
      let gap = (goal - action.time) % length;
      if (gap > length / 2) gap -= length;
      if (gap < -length / 2) gap += length;
      const reach = length * 0.9 * dt; // never quicker than a gentle beat
      action.timeScale = 0;
      action.time = (action.time + Math.max(-reach, Math.min(reach, gap * (1 - Math.exp(-5 * dt)))) + length) % length;
    } else {
      breath.current = 0;
      action.timeScale = rate;
    }
  });

  const s = fit.scale * MODEL.scale;
  return (
    <group ref={root} scale={s} position={[-fit.center.x * s, -fit.center.y * s, -fit.center.z * s]}>
      <group rotation={MODEL.rotation}>
        <primitive object={scene} />
      </group>
    </group>
  );
}

useGLTF.preload(url);
