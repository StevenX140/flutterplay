import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial, NeutralToneMapping, PMREMGenerator, Vector3,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BUTTERFLY, CAMERA, MODEL } from '../config';
import { ButterflyMotion } from '../lib/butterflyMotion';
import { coverScale, depthForApparentSize, leadPoint, videoToViewport, viewHalfExtents, viewportToWorld } from '../lib/coordinateMapping';
import type { ModelFit } from '../lib/modelRig';
import type { ButterflyPhase, TrackingFrame } from '../types';
import { ButterflyModel } from './ButterflyModel';

interface Props {
  tracking: RefObject<TrackingFrame>;
  video: RefObject<HTMLVideoElement | null>;
  calm: boolean;
  /** CSS pixels covered by the guide on the right. */
  guideWidth: number;
  /** Changes to replay the entrance. */
  take: number;
  onPhase: (phase: ButterflyPhase) => void;
  onContextLost: () => void;
}

const align = new URLSearchParams(location.search).has('align');

export default function ButterflyScene(props: Props) {
  return (
    <Canvas
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      camera={{ fov: CAMERA.fov, position: [0, 0, CAMERA.z], near: 0.1, far: 60 }}
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance', toneMapping: NeutralToneMapping }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener('webglcontextlost', props.onContextLost, { once: true });
      }}
      aria-hidden
    >
      <RoomLight video={props.video} />
      <Reflections />
      <Suspense fallback={null}>{align ? <AlignmentView /> : <Butterfly {...props} />}</Suspense>
    </Canvas>
  );
}

function Butterfly({ tracking, calm, guideWidth, take, onPhase }: Props) {
  const motion = useMemo(() => new ButterflyMotion(), []);
  const body = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const effort = useRef(1);
  const resting = useRef(false);
  const foot = useRef(0.09);
  const phase = useRef<ButterflyPhase>('flying');
  const perch = useMemo(() => new Vector3(), []);
  const depth = useRef(0);
  const shadowMap = useMemo(softDisc, []);
  useEffect(() => () => shadowMap.dispose(), [shadowMap]);
  useEffect(() => motion.restart(), [motion, take]);
  const onFit = useCallback((fit: ModelFit) => {
    foot.current = MODEL.footClearance ?? fit.foot;
  }, []);

  useFrame(({ size: viewport }, dt) => {
    if (!body.current || viewport.height === 0) return;
    const t = tracking.current;
    const { halfWidth, halfHeight } = viewHalfExtents(0, CAMERA.z, CAMERA.fov, viewport);
    const size = Math.min(BUTTERFLY.wingspan, halfWidth * 1.05);

    // fingertip -> screen -> world, at the depth that keeps the butterfly in proportion to this hand
    const video = { width: t.videoWidth, height: t.videoHeight };
    const palmPx = t.pointer ? viewport.height * 0.2 : t.palm * video.height * coverScale(video, viewport);
    const wantedDepth = MathUtils.clamp(depthForApparentSize(size, palmPx * BUTTERFLY.spanPerPalm, CAMERA.z, CAMERA.fov, viewport), -6, 2.6);
    depth.current = MathUtils.damp(depth.current, wantedDepth, 5, dt);
    const tip = t.pointer ?? videoToViewport(leadPoint(t.tip, t.velocity, performance.now() - t.seenAt), video, viewport);
    const lift = t.pointer ? 0 : palmPx * 0.07; // the landmark sits inside the finger; stand on its surface
    const world = viewportToWorld({ x: tip.x, y: tip.y - lift }, depth.current, CAMERA.z, CAMERA.fov, viewport);
    perch.set(world.x, world.y, depth.current);

    motion.update({
      dt, halfWidth, halfHeight, cameraZ: CAMERA.z, size,
      rightLimit: MathUtils.clamp(1 - (2 * guideWidth) / viewport.width - (guideWidth ? size / 2 / halfWidth : 0.26), -0.4, 0.74), foot: foot.current * size,
      invited: t.pinching || t.pointer !== null, perch, calm,
      follow: t.pointer ? 26 : MathUtils.clamp(1150 / t.interval, 9, 26),
    });
    effort.current = motion.effort;
    resting.current = motion.phase === 'perched';
    body.current.position.copy(motion.position);
    body.current.quaternion.copy(motion.quaternion);
    body.current.scale.setScalar(size);

    if (shadow.current) {
      shadow.current.position.set(perch.x, perch.y, perch.z - 0.02);
      shadow.current.scale.set(size * 0.42, size * 0.17, 1);
      (shadow.current.material as MeshBasicMaterial).opacity = 0.34 * motion.contact ** 2;
    }
    if (motion.phase !== phase.current) onPhase((phase.current = motion.phase));
    if (import.meta.env.DEV || location.search.includes('probe')) {
      (window as unknown as { __flutterplay: unknown }).__flutterplay = { motion, perch, tracking: t, size, tip };
    }
  });

  return (
    <>
      <mesh ref={shadow} renderOrder={-1}>
        <planeGeometry />
        <meshBasicMaterial map={shadowMap} transparent depthWrite={false} opacity={0} toneMapped={false} />
      </mesh>
      <group ref={body}>
        <ButterflyModel effort={effort} resting={resting} onFit={onFit} />
      </group>
    </>
  );
}

/** Key and fill lights that take their level and tint from the room on camera. */
function RoomLight({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const hemi = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const room = useMemo(() => ({ level: 0.75, tint: new Color(1, 0.96, 0.9) }), []);
  const context = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 9;
    return canvas.getContext('2d', { willReadFrequently: true });
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      const v = video.current;
      if (!context || !v?.srcObject || v.readyState < 2) {
        room.level = 0.75;
        room.tint.setRGB(1, 0.96, 0.9);
        return;
      }
      context.drawImage(v, 0, 0, 16, 9);
      const { data } = context.getImageData(0, 0, 16, 9);
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      const mean = (r + g + b) / 3 || 1;
      room.level = MathUtils.clamp(0.45 + (mean / (data.length / 4) / 255) * 0.8, 0.5, 1.1);
      room.tint.setRGB(r / mean, g / mean, b / mean).lerp(new Color(1, 0.98, 0.94), 0.65);
    }, 500);
    return () => clearInterval(id);
  }, [context, room, video]);

  useFrame((_, dt) => {
    if (!hemi.current || !key.current) return;
    hemi.current.intensity = MathUtils.damp(hemi.current.intensity, 2.3 * room.level, 2, dt);
    key.current.intensity = MathUtils.damp(key.current.intensity, 2.9 * room.level, 2, dt);
    key.current.color.lerp(room.tint, 1 - Math.exp(-2 * dt));
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#fff6e8', '#c4ab8e', 1.7]} />
      <directionalLight ref={key} position={[-3, 6, 7]} intensity={2.1} />
      <directionalLight position={[2, -3, 9]} intensity={0.9} color="#ffe9cf" />
    </>
  );
}

/** A soft studio for the eyes and scales to catch. Built in code, nothing to download. */
function Reflections() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const room = new RoomEnvironment(), pmrem = new PMREMGenerator(gl);
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
      room.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** ?align: the raw model against its axes, for setting MODEL.rotation. Blue is the head, green the back. */
function AlignmentView() {
  const effort = useRef(0.4);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.set(4, 4, 7);
    camera.lookAt(0, 0, 0);
  }, [camera]);
  return (
    <group scale={3}>
      <axesHelper args={[1]} />
      <ButterflyModel effort={effort} onFit={(fit) => console.info('FlutterPlay model fit', fit)} />
    </group>
  );
}

function softDisc() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fill.addColorStop(0, 'rgba(24,12,4,1)');
  fill.addColorStop(0.5, 'rgba(24,12,4,0.45)');
  fill.addColorStop(1, 'rgba(24,12,4,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
