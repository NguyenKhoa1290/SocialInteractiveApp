// Browser/GPU regression check. No IPTV providers, accounts or production data.
import assert from 'node:assert/strict';
import { createServer as httpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from '../Frontend/node_modules/vite/dist/node/index.js';

const clipPath = join(tmpdir(), `callimeet-fsr-check-${process.pid}.webm`);
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15', '-t', '2', '-c:v', 'libvpx', '-an', '-y', clipPath]);
const clip = await readFile(clipPath);
const media = httpServer((_req, res) => { res.setHeader('Content-Type', 'video/webm'); res.end(clip); });
await new Promise(r => media.listen(0, '127.0.0.1', r));
const mediaPort = media.address().port;
const server = await createServer({
  root: fileURLToPath(new URL('../Frontend', import.meta.url)),
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'fsr-test-page', configureServer(s) {
    s.middlewares.use(async (req, res, next) => {
      if (req.url !== '/__fsr-check') return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await s.transformIndexHtml(req.url, '<div id="root"></div><script type="module" src="/checks/fsr-fixture.tsx"></script>'));
    });
  } }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'],
    executablePath: process.env.CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
  const page = await browser.newPage();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(base + '/__fsr-check');
  const gpu = await page.evaluate(async () => {
    const { upscaleOutputSize, upscaleTargetChoices } = await import('/src/pages/meeting/upscaleSizing.ts');
    const { createFsrcnnRenderer, loadFsrcnnSource } = await import('/src/pages/meeting/fsrcnnRenderer.ts');
    const { referenceFsrcnn } = await import('/checks/fsrcnn-reference.ts');
    const model = await loadFsrcnnSource();
    const source = document.createElement('canvas'); source.width = 32; source.height = 18;
    const ctx = source.getContext('2d');
    const output = document.createElement('canvas'); const renderer = createFsrcnnRenderer(output, model);
    const gl = output.getContext('webgl2');
    const pixel = (x, y) => { const a = new Uint8Array(4); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, a); return [...a]; };
    const constants = [];
    for (const value of [0, 64, 128, 255]) {
      ctx.fillStyle = `rgb(${value},${value},${value})`; ctx.fillRect(0, 0, 32, 18);
      renderer.draw(source, 32, 18, 720); constants.push({ value, pixel: pixel(32, 18) });
    }
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 32, 9);
    ctx.fillStyle = 'blue'; ctx.fillRect(0, 9, 32, 9);
    const size = renderer.draw(source, 32, 18, 720);
    const top = pixel(32, 33), bottom = pixel(32, 2);
    const native = renderer.draw(source, 32, 18, 10);
    const pattern = ctx.createImageData(32, 18), luma = new Float64Array(32*18);
    for (let y=0; y<18; y++) for (let x=0; x<32; x++) {
      const value = (x*31+y*57+x*y*3)%256, p=(y*32+x)*4;
      pattern.data.set([value,value,value,255],p);
      luma[(17-y)*32+x]=value/255; // GL readPixels and shader rows start at the bottom.
    }
    ctx.putImageData(pattern,0,0); renderer.draw(source,32,18,36);
    const actual = new Uint8Array(64*36*4); gl.readPixels(0,0,64,36,gl.RGBA,gl.UNSIGNED_BYTE,actual);
    const reference = referenceFsrcnn(model,luma,32,18);
    let maxError=0;
    for (let i=0;i<reference.length;i++) for (let c=0;c<3;c++) maxError=Math.max(maxError,Math.abs(reference[i]-actual[i*4+c]));
    // A wide, short texture proves the app no longer imposes a 4096px ceiling
    // without allocating a full 4K video frame on software-rendered CI GPUs.
    source.width = 2200; source.height = 16;
    const hardwareLimit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    const over4096 = renderer.draw(source, 2200, 16, 32);
    renderer.dispose();
    return { constants, top, bottom, size, native, maxError, over4096, hardwareLimit, wide: upscaleOutputSize(3840, 1600, 2160),
      limited: upscaleOutputSize(3840, 1600, 2160, 4096), portrait: upscaleOutputSize(360, 640, 1080),
      targets: [[0, 0], [640, 480], [1280, 720], [1920, 1080], [3840, 2160]].map(([w, h]) => upscaleTargetChoices(w, h)) };
  });
  for (const { value, pixel } of gpu.constants) assert(pixel.slice(0, 3).every(v => Math.abs(v - value) <= 2), `Constant ${value} changed`);
  assert(gpu.top[0] > 245 && gpu.top[2] < 5 && gpu.bottom[2] > 245 && gpu.bottom[0] < 5, 'Video orientation/color changed');
  assert.deepEqual(gpu.size, { width: 64, height: 36 }); assert.equal(gpu.native, null);
  assert(gpu.maxError <= 3, `FSRCNNX diverges from original weights: maximum error ${gpu.maxError}/255`);
  assert.equal(gpu.wide.width, 5184); assert.equal(gpu.limited.width, 4096); assert.equal(gpu.portrait.height, 1080);
  if (gpu.hardwareLimit >= 4400) assert.deepEqual(gpu.over4096, { width: 4400, height: 32 });
  assert.deepEqual(gpu.targets, [[], [480, 540, 720, 960], [720, 1080, 1440], [1080, 1440, 2160], [2160]]);
  console.log('PASS WebGL2 FSRCNNX 14-pass compile, flat colors, orientation, sizing and native bypass');
  console.log(`PASS original-weight CPU reference vs GPU: maximum error ${gpu.maxError}/255`);

  // Actual decoded video frames (generated locally, without any source account).
  await page.locator('#source').waitFor();
  await page.locator('#source').evaluate(async (video, bytes) => {
    video.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/webm' }));
    video.loop = true; await video.play();
  }, [...clip]);
  const toggle = page.getByRole('switch', { name: 'Nâng độ phân giải FSRCNNX 8-0-4-1' });
  const target = page.getByLabel('Độ phân giải đích');
  await page.getByText('Video hiện tại: 320 × 180.', { exact: true }).waitFor();
  assert.deepEqual(await target.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['180', '240', '360']);
  assert.equal(await target.inputValue(), '360');
  const original = await page.locator('#source').getAttribute('src');
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active'));
  assert.deepEqual(await page.locator('canvas').evaluate(c => [c.width, c.height]), [640, 360]);
  await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click();
  assert(await page.locator('#source').evaluate(v => v.paused));
  await page.getByRole('button', { name: 'Phát', exact: true }).click();
  await target.selectOption('240');
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active') && !document.querySelector('canvas').hidden && document.querySelector('canvas').height === 240);
  await target.selectOption('360');
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active') && !document.querySelector('canvas').hidden && document.querySelector('canvas').height === 360);
  assert.equal(await page.locator('#source').getAttribute('src'), original);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `UI overflows at ${width}px`);
  }
  if (process.env.FSR_SCREENSHOT) await page.screenshot({ path: process.env.FSR_SCREENSHOT, fullPage: true });
  await toggle.click();
  await page.waitForFunction(() => !document.querySelector('.iptv-fsr-active') && document.getElementById('source').controls);
  assert(!await page.locator('#source').evaluate(v => v.paused));
  // Simulate an adaptive-resolution resize event without replacing/reloading the stream.
  await page.locator('#source').evaluate(v => {
    Object.defineProperty(v, 'videoWidth', { configurable: true, value: 640 });
    Object.defineProperty(v, 'videoHeight', { configurable: true, value: 480 });
    v.dispatchEvent(new Event('resize'));
  });
  await page.getByText('Video hiện tại: 640 × 480.', { exact: true }).waitFor();
  assert.deepEqual(await target.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['480', '540', '720', '960']);
  assert.equal(await target.inputValue(), '480');
  await page.locator('#source').evaluate(v => {
    delete v.videoWidth; delete v.videoHeight; v.dispatchEvent(new Event('resize'));
  });
  await page.getByText('Video hiện tại: 320 × 180.', { exact: true }).waitFor();
  assert.equal(await target.inputValue(), '360');
  assert.equal(await page.locator('#source').getAttribute('src'), original);
  console.log('PASS source resolution detected while off, dynamic 2x target limits and adaptive resize without reload');
  console.log('PASS real decoded video, pause/play, target change without reload, disable restores native controls');

  // Model a CDM becoming attached after a clear frame: stop covering the video
  // immediately even if the GPU upload would silently return black pixels.
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active'));
  await page.locator('#source').evaluate(v => {
    Object.defineProperty(v, 'mediaKeys', { configurable: true, value: {} });
    v.dispatchEvent(new Event('encrypted'));
  });
  await page.getByRole('status').filter({ hasText: 'EME/DRM' }).waitFor();
  assert(await page.locator('#source').evaluate(v => !v.paused && v.controls));
  assert(await page.locator('canvas').evaluate(c => c.hidden));
  assert.equal(await page.locator('#source').getAttribute('src'), original);
  await page.locator('#source').evaluate(v => { delete v.mediaKeys; v.dispatchEvent(new Event('loadeddata')); });
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active'));
  await toggle.click();
  console.log('PASS EME/DRM keeps native video visible, no reload or playback interruption');

  await toggle.click();
  await page.waitForFunction(() => document.querySelector('.iptv-fsr-active'));
  await page.locator('canvas').evaluate(c => c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.waitForFunction(() => !document.querySelector('.iptv-fsr-active'));
  assert(!await page.locator('#source').evaluate(v => v.paused));
  console.log('PASS context loss falls back without stopping playback');
  await toggle.click();
  await page.locator('#source').evaluate(async (v, url) => { v.src = url; await v.play(); }, `http://127.0.0.1:${mediaPort}/video.webm`);
  await toggle.click();
  await page.getByRole('status').filter({ hasText: 'Không thể xử lý' }).waitFor();
  assert(!await page.locator('#source').evaluate(v => v.paused));
  assert(await page.locator('#source').evaluate(v => v.controls));
  console.log('PASS cross-origin frame blocked: original playback and controls preserved');
  const unsupported = await browser.newPage();
  await unsupported.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) { return type === 'webgl2' ? null : original.call(this, type, ...args); };
  });
  await unsupported.goto(base + '/__fsr-check');
  await unsupported.locator('#source').evaluate(async (v, bytes) => {
    v.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/webm' })); v.loop = true; await v.play();
  }, [...clip]);
  await unsupported.getByRole('switch', { name: 'Nâng độ phân giải FSRCNNX 8-0-4-1' }).click();
  await unsupported.getByRole('status').filter({ hasText: 'Không thể xử lý' }).waitFor();
  assert(await unsupported.locator('#source').evaluate(v => !v.paused && v.controls));
  console.log('PASS WebGL2 unavailable: original playback and controls preserved');

  const noFloat = await browser.newPage();
  await noFloat.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function(name) {
      return name === 'EXT_color_buffer_float' ? null : original.call(this, name);
    };
  });
  await noFloat.goto(base + '/__fsr-check');
  await noFloat.locator('#source').evaluate(async (v, bytes) => {
    v.src=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'video/webm'}));v.loop=true;await v.play();
  }, [...clip]);
  await noFloat.getByRole('switch').click();
  await noFloat.getByRole('status').filter({ hasText: 'Không thể xử lý' }).waitFor();
  assert(await noFloat.locator('#source').evaluate(v => !v.paused && v.controls));
  assert(await noFloat.locator('canvas').evaluate(c => c.hidden));
  console.log('PASS FP16 render targets unavailable: native video remains visible');

  const loading = await browser.newPage();
  let heldModel;
  await loading.route('**/upscalers/FSRCNNX_x2_8-0-4-1.glsl', route => { heldModel = route; });
  await loading.goto(base + '/__fsr-check');
  await loading.locator('#source').evaluate(async (v, bytes) => {
    v.src=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'video/webm'}));v.loop=true;await v.play();
  }, [...clip]);
  await loading.getByRole('switch').click();
  await loading.getByRole('status').filter({hasText:'Đang tải bộ xử lý'}).waitFor();
  await loading.getByRole('switch').click();
  assert(heldModel, 'Model request was not intercepted');
  await heldModel.fulfill({status:404,body:'Unavailable'});
  await loading.unroute('**/upscalers/FSRCNNX_x2_8-0-4-1.glsl');
  await loading.route('**/upscalers/FSRCNNX_x2_8-0-4-1.glsl', route => route.fulfill({status:404,body:'Unavailable'}));
  await loading.getByRole('switch').click();
  await loading.getByRole('status').filter({ hasText: 'Không thể xử lý' }).waitFor();
  assert(await loading.locator('#source').evaluate(v => !v.paused && v.controls));
  assert(await loading.locator('canvas').evaluate(c => c.hidden));
  console.log('PASS toggle off during model loading and missing model preserve native playback');
} finally {
  await browser?.close(); await server.close(); media.closeAllConnections(); await new Promise(r => media.close(r)); await rm(clipPath, { force: true });
}
