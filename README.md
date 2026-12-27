# FlutterPlay

[**Try it live**](https://stevenx140.github.io/flutterplay/)

![A violet butterfly resting on the fingertip of a pinching hand, with the gesture guide on the right](docs/flutterplay.webp)

A butterfly flies in front of your live webcam image. Bring your thumb and index finger together and it comes to land on your fingertip; open your hand and it leaves.

Everything runs in the browser. There is no backend, and no video leaves the device.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Open the address Vite prints. Browsers allow camera access only on `localhost` or `https://`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the build locally |
| `npm test` | Unit tests: pinch, coordinate mapping, flight |
| `npm run test:e2e` | Drives the built app in Google Chrome with a posed 3D hand on a fake webcam. Run `npm run build` first. Screenshots go to `e2e/output/` |

## The butterfly model

`public/models/butterfly.glb` is currently a **stand-in**: an original rigged butterfly with translucent violet wings, made by `scripts/make-standin-butterfly.mjs`. How large it appears is set by `BUTTERFLY` in `src/config.ts`. To use your own:

1. Replace `public/models/butterfly.glb` with your file, keeping the name.
2. Open the app with `?align` added to the address. The head should point along the blue axis and the back along the green one. If not, set `MODEL.rotation` in `src/config.ts`.
3. The browser console lists the measured fit. Size, body centre and foot height are worked out from the model; override them with `MODEL.scale` and `MODEL.footClearance`.
4. If the wings beat too fast or slow, change `MODEL.playbackRate`. If the wrong clip plays, name the right one in `MODEL.clip`.

A model with no animation clip still flaps if its left and right wings are separate nodes with "wing" in their names. Draco and Meshopt files need care: drei fetches the Draco decoder from Google's CDN.

Check the licence of the model you download. Many (CC BY, for example) require visible credit.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository with `main` as the default branch.
2. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Push to `main`, or run **Deploy to GitHub Pages** from the Actions tab.

The build uses relative paths, so it works at `https://<user>.github.io/<any-repo>/` with nothing to edit. Pages serves over HTTPS, which the camera needs.

## How it fits together

| Part | Job |
| --- | --- |
| `hooks/useCamera` | Webcam stream, permission and device errors |
| `workers/hand.worker` | MediaPipe Hand Landmarker, off the main thread |
| `hooks/usePinchGesture`, `lib/gestureMath` | Fingertip smoothing, pinch relative to hand size, hysteresis |
| `lib/coordinateMapping` | Video to screen (mirror and crop) to 3D |
| `lib/butterflyMotion` | Behaviour: flying, noticing, approaching, landing, perched, takeoff |
| `lib/modelRig` | Measures any GLB, picks its wing clip, fallback wing hinge |
| `config.ts` | Every tunable, including pinch thresholds |

Hand data lives in one mutable object that the render loop reads, so tracking never re-renders React.

The WASM runtime is copied from `node_modules` on each `dev` and `build`.

## License

[MIT](LICENSE). Some bundled parts keep their own licences:

- `public/mediapipe/hand_landmarker.task`: Google's MediaPipe hand model, Apache 2.0.
- Hand pictures in `src/assets` and `e2e/fixtures`, also seen in the photo above: rendered from the `generic-hand` model in `@webxr-input-profiles/assets`, MIT.
- Newsreader typeface: SIL Open Font License 1.1.
