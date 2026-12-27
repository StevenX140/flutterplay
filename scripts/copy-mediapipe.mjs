// Copies the MediaPipe WASM runtime out of node_modules so it is served from
// our own origin. Only the vision runtime is needed for hand landmarks.
import { cp, mkdir, access } from 'node:fs/promises';

const from = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const to = new URL('../public/mediapipe/wasm/', import.meta.url);
const files = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];

await mkdir(to, { recursive: true });
await Promise.all(files.map((f) => cp(new URL(f, from), new URL(f, to))));
await access(new URL('../public/mediapipe/hand_landmarker.task', import.meta.url)).catch(() => {
  console.error('Missing public/mediapipe/hand_landmarker.task (see README).');
  process.exit(1);
});
