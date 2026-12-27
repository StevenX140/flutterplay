// End-to-end checks against the production build, served from a sub-path the way
// GitHub Pages does. A posed 3D hand is played through a fake webcam, so the real
// MediaPipe model, mapping and flight code all run. Needs Google Chrome.
//   npm run build && npm run test:e2e
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = join(here, '../dist'), out = join(here, 'output');
mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.startsWith('/some-repo/') ? join(dist, path.slice(11) || 'index.html') : '';
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(0);
const ORIGIN = `http://localhost:${server.address().port}`, URL_ = `${ORIGIN}/some-repo/?probe`;

const hands = Array.from({ length: 9 }, (_, i) => `data:image/png;base64,${readFileSync(join(here, `fixtures/hand-${i}.png`), 'base64')}`);
const tips = JSON.parse(readFileSync(join(here, 'fixtures/index-tips.json'), 'utf8'));

const fakeWebcam = ({ hands }) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }), g = canvas.getContext('2d');
  const images = hands.map((src) => Object.assign(new Image(), { src }));
  const hand = (window.__hand = { x: 640, y: 380, k: 0, target: 0, visible: true, size: 1.25 });
  setInterval(() => {
    const wall = g.createLinearGradient(0, 0, 1280, 720);
    wall.addColorStop(0, '#cfc8bb'); wall.addColorStop(1, '#7f7a70');
    g.fillStyle = wall; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#5d6a66'; g.fillRect(90, 60, 210, 300);
    g.fillStyle = '#a9835e'; g.fillRect(980, 380, 300, 340);
    hand.k += Math.sign(hand.target - hand.k) * Math.min(0.5, Math.abs(hand.target - hand.k));
    const w = 640 * hand.size, h = 480 * hand.size;
    if (hand.visible) g.drawImage(images[Math.round(hand.k)], hand.x - w / 2, hand.y - h / 2, w, h);
  }, 33);
  navigator.mediaDevices.getUserMedia = async () => (window.__stream = canvas.captureStream(30));
};

const only = process.argv.slice(2); // e.g. node e2e/run.mjs pinchJourney
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : `  (${detail})`}`); };
const watch = (page, name) => {
  const bad = [];
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
  page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(ORIGIN)) bad.push(`external ${r.url()}`); });
  return async () => {
    await page.close();
    check(`${name}: no page errors, 404s or external requests`, bad.length === 0, bad.slice(0, 3).join(' | '));
  };
};
const state = (page) => page.evaluate(() => {
  const f = window.__flutterplay;
  return { phase: f.motion.phase, contact: f.motion.contact, effort: f.motion.effort, interval: f.tracking.interval, pinching: f.tracking.pinching, ratio: f.tracking.ratio, hand: f.tracking.hand, tip: { ...f.tip }, at: f.motion.position.toArray() };
});
const phase = (page, wanted, timeout = 14000) =>
  page.waitForFunction((w) => window.__flutterplay?.motion.phase === w, wanted, { timeout, polling: 30 }).then(() => true, () => false);

async function pinchJourney(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const done = watch(page, 'pinch');
  await page.addInitScript(fakeWebcam, { hands });
  await page.goto(URL_);
  await page.getByRole('button', { name: 'Open the camera' }).click();
  await page.waitForFunction(() => window.__flutterplay?.tracking.hand, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  let s = await state(page);
  check('open hand is seen and is not a pinch', s.hand && !s.pinching && s.phase === 'flying', `ratio ${s.ratio.toFixed(2)}`);
  await page.screenshot({ path: join(out, '1-open-hand.png') });

  await page.evaluate(() => {
    window.__log = []; let last = null, prev = null, t0 = 0;
    const f = window.__flutterplay.motion;
    window.__fastest = 0;
    const tick = (t) => { if (f.phase !== last) __log.push((last = f.phase)); if (prev && t > t0) __fastest = Math.max(__fastest, f.position.distanceTo(prev) / Math.max((t - t0) / 1000, 1 / 60)); prev = f.position.clone(); t0 = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    __hand.target = 8;
  });
  await phase(page, 'approaching');
  await page.screenshot({ path: join(out, '2-approach.png') });
  const landed = await phase(page, 'perched');
  await page.waitForTimeout(1500);
  s = await state(page);
  check('pinch brings the butterfly to rest', landed && s.pinching && s.phase === 'perched', `ratio ${s.ratio.toFixed(2)}`);
  // where the drawn fingertip really is, mirrored
  const real = { x: 1280 - (640 + (tips[8][0] - 320) * 1.25), y: 380 + (tips[8][1] - 240) * 1.25 };
  const miss = Math.hypot(s.tip.x - real.x, s.tip.y - real.y);
  check('tracked fingertip matches the mirrored image', miss < 30, `${miss.toFixed(1)} px off`);
  check('greeting is shown', await page.getByText('Hello, little friend.').isVisible());
  check('wings slow down at rest', s.effort < 0.3, s.effort.toFixed(2));
  await page.screenshot({ path: join(out, '3-perched.png') });

  await page.evaluate(() => new Promise((r) => { let n = 0; const id = setInterval(() => { __hand.x -= 5; __hand.y += 1; if (++n > 50) { clearInterval(id); r(); } }, 33); }));
  await page.waitForTimeout(500);
  const moved = await state(page);
  const moves = await page.evaluate(() => ({ x: __hand.x - 640, y: __hand.y - 380 }));
  const adrift = Math.hypot(moved.tip.x - (real.x - moves.x), moved.tip.y - (real.y + moves.y));
  check('it is still on the fingertip after the hand moves', adrift < 40, `${adrift.toFixed(1)} px off, a reading every ${moved.interval.toFixed(0)} ms`);
  check('it rides the finger as the hand moves', moved.phase === 'perched' && moved.at[0] - s.at[0] > 1, `moved ${(moved.at[0] - s.at[0]).toFixed(2)} units`);
  await page.screenshot({ path: join(out, '4-carried.png') });

  await page.evaluate(() => { __hand.target = 0; });
  check('opening the hand releases it', await phase(page, 'takeoff', 3000));
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(out, '5-takeoff.png') });
  check('it returns to free flight', await phase(page, 'flying', 4000));
  const { log, fastest } = await page.evaluate(() => ({ log: __log, fastest: __fastest }));
  check('phases run in order', log.join(' ').includes('noticing approaching landing perched takeoff flying'), log.join(' > '));
  check('it never teleports', fastest < 12, `peak ${fastest.toFixed(1)} units/s`);

  await page.evaluate(() => { __hand.target = 8; });
  await phase(page, 'perched');
  await page.evaluate(() => { __hand.visible = false; });
  check('losing the hand releases it', await phase(page, 'takeoff', 3000));
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => (performance.now() - t0 > 2000 ? r(n / 2) : (n++, requestAnimationFrame(f))); f(); }));
  console.log(`     ${fps} frames/s with tracking running, on this machine`);
  await page.getByRole('button', { name: 'Turn camera off' }).click();
  check('turning the camera off stops the stream', await page.evaluate(() => __stream.getTracks().every((t) => t.readyState === 'ended')));
  check('and offers to open it again', await page.getByRole('button', { name: 'Open the camera' }).isVisible());
  await done();
}

async function droppedStream(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(fakeWebcam, { hands });
  await page.goto(URL_);
  await page.getByRole('button', { name: 'Open the camera' }).click();
  const live = () => page.waitForFunction(() => document.querySelector('video').dataset.live === 'true', null, { timeout: 8000 }).then(() => true, () => false);
  await live();
  const drop = () => page.evaluate(() => { const [t] = window.__stream.getVideoTracks(); t.stop(); t.dispatchEvent(new Event('ended')); });
  await drop();
  await page.waitForFunction(() => document.querySelector('video').dataset.live === 'false');
  check('a dropped camera reconnects by itself', await live());
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('gone', 'NotFoundError')); });
  await drop();
  check('an unplugged camera is reported', await page.getByText('No camera found').waitFor({ timeout: 8000 }).then(() => true, () => false));
  await page.close();
}

async function realDevice(browser) { // Chrome's own fake camera through the untouched getUserMedia
  const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const done = watch(page, 'device');
  await page.goto(URL_);
  const live = await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0 && document.querySelector('video').dataset.live === 'true', null, { timeout: 15000 }).then(() => true, () => false);
  check('a returning visitor with permission goes straight to live video', live, live ? '' : await page.evaluate(async () => `${document.querySelector('.ui-line').innerText} | ${(await navigator.permissions.query({ name: 'camera' })).state}`));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, '8-guide-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(out, '9-guide-phone.png') });
  check('the guide clears the sentence below it on a phone', await page.evaluate(() => document.querySelector('.guide').getBoundingClientRect().bottom <= document.querySelector('.ui-line').getBoundingClientRect().top));
  await page.getByRole('button', { name: 'Hide guide' }).click();
  check('the guide can be hidden', (await page.locator('.guide').count()) === 0);
  await done();
}

async function denied(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const done = watch(page, 'denied');
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await page.goto(URL_);
  await page.getByRole('button', { name: 'Open the camera' }).click();
  check('a blocked camera is explained', await page.getByText('Your browser is blocking the camera').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.waitForFunction(() => window.__flutterplay);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, '6-phone-denied.png') });
  await page.mouse.move(180, 330);
  await page.mouse.down();
  check('press and hold works without a camera', await phase(page, 'perched'));
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(out, '7-phone-hold.png') });
  await page.mouse.up();
  check('letting go releases it', await phase(page, 'takeoff', 2000));
  check('nothing overflows on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('button, .line')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })));
  await done();
}

async function noWebGL(browser) {
  const page = await browser.newPage();
  await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : get.call(this, type, ...a); }; });
  await page.goto(URL_);
  check('missing WebGL is explained', await page.getByText('Turn on hardware acceleration').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.close();
}

async function missingModel(browser) {
  const page = await browser.newPage();
  await page.route('**/butterfly.glb', (r) => r.fulfill({ status: 404 }));
  await page.goto(URL_);
  check('a missing model is explained', await page.getByText('The butterfly could not be loaded').waitFor({ timeout: 8000 }).then(() => true, () => false));
  await page.close();
}

async function reducedMotion(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__flutterplay);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  check('reduced motion still lands', await phase(page, 'perched', 20000));
  await page.close();
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=default', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  // The timing-sensitive journey gets the GPU to itself; the light checks share it.
  for (const group of [[pinchJourney], [denied, noWebGL, missingModel], [droppedStream, reducedMotion], [realDevice]]) {
    await Promise.all(group.filter((run) => !only.length || only.includes(run.name)).map((run) => run(browser).catch((e) => check(run.name, false, e.message.split('\n')[0]))));
  }
} finally {
  // Chrome sometimes hangs while closing; the results are already in.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
  server.close();
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
