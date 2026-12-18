// Local video only. GPU inference is exercised when WebGPU is available; all
// environments must pass the native-playback/fallback and model-integrity checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer as httpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from '../Frontend/node_modules/vite/dist/node/index.js';

const assets = new URL('../Frontend/public/framegen/', import.meta.url);
const testAssets = new URL('../Frontend/checks/framegen-assets/', import.meta.url);
const upstream = JSON.parse(await readFile(new URL('upstream.json', assets)));
const mirror=upstream.distribution;
assert.match(mirror.commit,/^[a-f0-9]{40}$/,'Asset distribution must pin a full commit, not a branch');
assert.equal(mirror.repository,'NguyenKhoa1290/SocialInteractiveApp');
const remoteBase=`https://raw.githubusercontent.com/${mirror.repository}/${mirror.commit}/${mirror.path}`;
const loader=await readFile(new URL('../Frontend/src/pages/meeting/framegenAssets.ts',import.meta.url),'utf8');
assert(loader.includes(`export const FRAMEGEN_ASSET_BASE = "${remoteBase}"`),'Asset loader must match the distribution manifest');
const lightNames=['flyhigh_web_bg.wasm','flyhighfg2s.bin','flyhighfg2s.json','graph2s.json'];
const externalNames=[...lightNames,'flyhighfg2.bin','flyhighfg2.json','graph2.json'];
const external=new Map(await Promise.all(externalNames.map(async name=>[name,await readFile(new URL(name,testAssets))])));
for (const [name, hash] of Object.entries(upstream.files)) {
  assert.equal(createHash('sha256').update(external.get(name)||await readFile(new URL(name, assets))).digest('hex'), hash, `Changed vendor file: ${name}`);
}
console.log('PASS pinned FlyHigh runtime and actual FlyHighFG2s model integrity');
const clipPath = join(tmpdir(), `callimeet-framegen-${process.pid}.webm`);
const size=process.env.FRAMEGEN_CHECK_SIZE || '320x180';
execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',`testsrc2=size=${size}:rate=25`,'-t','30','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-an','-y',clipPath]);
const clipBuffer=await readFile(clipPath),clip = [...clipBuffer];
const media=httpServer((_req,res)=>{res.setHeader('Content-Type','video/webm');res.end(clipBuffer);});
await new Promise(r=>media.listen(0,'127.0.0.1',r));
const server = await createServer({ root: fileURLToPath(new URL('../Frontend', import.meta.url)), server: { host:'127.0.0.1',port:0 },
  plugins: [{name:'framegen-check',configureServer(s) {s.middlewares.use(async(req,res,next)=>{
    if(req.url!=='/__framegen-check') return next();
    res.setHeader('Content-Type','text/html');res.end(await s.transformIndexHtml(req.url,'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/checks/framegen-fixture.tsx"></script>'));
  });}}] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({headless:true,args:['--enable-unsafe-webgpu'],executablePath:process.env.CHROME_PATH || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
  const base=`http://127.0.0.1:${server.httpServer.address().port}`;
  async function start(page) {
    // Keep CI independent of GitHub uptime while exercising the real external
    // URL, CORS, SHA-256 verification and browser Cache Storage paths.
    if(process.env.FRAMEGEN_LIVE_UPSTREAM!=='1') await page.context().route(remoteBase+'*',async route=>{
      const name=new URL(route.request().url()).pathname.split('/').pop();
      assert(external.has(name),`Unexpected external asset: ${name}`);
      await route.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:external.get(name)});
    });
    await page.goto(base+'/__framegen-check');
    await page.locator('#source').evaluate(async(v,bytes)=>{
      v.src=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'video/webm'}));v.loop=true;await v.play();
    },clip);
  }
  async function native(page) {
    assert(await page.locator('#source').evaluate(v=>!v.paused&&v.controls));
    assert(await page.locator('canvas').evaluate(c=>c.hidden));
  }
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const modelRequests=[];
  page.on('request',r=>{
    assert(!r.url().startsWith('https://raw.githubusercontent.com/MONZikWasTaken/Framegen/'),'Runtime must not depend on the original upstream repository');
    if(r.url().startsWith(remoteBase)) modelRequests.push(r.url());
    assert(!new RegExp('/framegen/(flyhigh_web_bg\\.wasm|flyhighfg2s\\.(bin|json)|graph2s\\.json)$').test(r.url()),'Large assets must not be fetched from Callimeet');
  });
  await start(page);await native(page);assert.equal(modelRequests.length,0);
  const original=await page.locator('#source').getAttribute('src');
  await page.locator('#source').evaluate(v=>Object.defineProperty(v,'mediaKeys',{configurable:true,value:{}}));
  await page.getByRole('switch').click();
  await page.getByRole('status').filter({hasText:'EME/DRM'}).waitFor();await native(page);assert.equal(modelRequests.length,0);
  await page.getByRole('switch').click();
  await page.locator('#source').evaluate(v=>{delete v.mediaKeys;});
  await page.setViewportSize({width:800,height:800});
  await native(page);assert.equal(modelRequests.length,0);
  assert.equal(await page.locator('#source').getAttribute('src'),original);
  console.log('PASS default off, no eager model load, DRM fallback without stream reload');

  const unsupported=await browser.newPage();
  await unsupported.addInitScript(()=>Object.defineProperty(navigator,'gpu',{configurable:true,value:undefined}));
  await start(unsupported);await unsupported.getByRole('switch').click();
  await unsupported.getByRole('status').filter({hasText:'chưa hỗ trợ WebGPU'}).waitFor();await native(unsupported);
  console.log('PASS WebGPU unavailable keeps native video and controls');

  const gpu=await page.evaluate(async()=>{
    try {
      const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
      if(!adapter) return null;
      const info=adapter.info || {};
      return {software:!!adapter.isFallbackAdapter || !!info.isFallbackAdapter || /swiftshader|llvmpipe|software/i.test(Object.values(info).join(' ')+info.description+info.architecture)};
    }catch{return null;}
  });
  if(gpu && (!gpu.software || process.env.FRAMEGEN_REQUIRE_GPU==='1')) {
    await page.setViewportSize({width:1280,height:800});
    page.on('pageerror',e=>console.log('Browser error:',e.message));
    await page.evaluate(async()=>{
      const fh=await import('/framegen/flyhigh_web.js');
      const create=fh.FhEngine.create;
      fh.FhEngine.create=async(options)=>{
        const engine=await create(options);window.__framegenGpu=engine.info();
        const load=engine.loadModel.bind(engine);
        engine.loadModel=(...args)=>{window.__framegenModel=JSON.parse(args[1]).meta.model;return load(...args);};
        return engine;
      };
      const source=fh.FhPacer.prototype.sourceFrame;
      fh.FhPacer.prototype.sourceFrame=function(...args){window.__framegenOptions=this.options();window.__framegenMode=this.options().mode;return source.apply(this,args);};
    });
    await page.getByRole('switch').click();
    try {
      await page.waitForFunction(()=>!document.querySelector('canvas').hidden,{},{timeout:60000});
    } catch(e) {console.log('Framegen status:',await page.getByRole('status').textContent());throw e;}
    assert.deepEqual(await page.evaluate(()=>{
      const c=document.querySelector('canvas');
      return [c.width,c.height];
    }),await page.locator('#source').evaluate(v=>[v.videoWidth,v.videoHeight]),'Framegen must preserve source resolution');
    await page.getByRole('status').filter({hasText:/Framegen 2×:.*Đích \d+ FPS.*Nhịp trình duyệt \d+ Hz/}).waitFor();
    console.log('GPU:',await page.evaluate(()=>window.__framegenGpu));
    console.log('GPU presentation:',await page.getByRole('status').textContent());
    assert.equal(await page.evaluate(()=>window.__framegenOptions.fps_limit),null,'No fixed FPS ceiling');
    assert.equal(await page.evaluate(()=>window.__framegenOptions.limit_to_display),true,'Output must respect display refresh');
    const pacing=await page.evaluate(async()=>{
      const fh=await import('/framegen/flyhigh_web.js');
      const cases=[60,120,144,360].map(hz=>({hz,sourceFps:100,factor:4}));
      cases.push({hz:60,sourceFps:25,factor:4},{hz:120,sourceFps:25,factor:4},
        {hz:120,sourceFps:30,factor:2},{hz:120,sourceFps:30,factor:4});
      return cases.map(({hz,sourceFps,factor})=>{
        const pacer=new fh.FhPacer({...window.__framegenOptions,mode:{factor},mid_cost_seed_ms:0.1,pair_cost_seed_ms:0.1});
        let nextSource=0,presents=0,sourceId=0;
        const generate=(now,requests)=>{for(const r of requests)pacer.generated(now,r.id,0);};
        for(let tick=0;tick<8*hz;tick++) {
          const now=tick*1000/hz;
          if(now+0.001>=nextSource) {
            generate(now,pacer.sourceFrame(now,{id:sourceId++%12,ptsMs:nextSource,kind:'motion',motion:1}));
            nextSource+=1000/sourceFps;generate(now,pacer.pairReady(now));
          }
          const result=pacer.tick(now);generate(now,result.generate);
          if(now>=4000&&result.present)presents++;
        }
        pacer.free();return {hz,sourceFps,factor,fps:presents/4};
      });
    });
    for(const {hz,sourceFps,factor,fps} of pacing){
      const target=Math.min(hz,sourceFps*factor);
      assert(fps<=target,`Must respect ${hz} Hz and ${factor}x`);
      assert(fps>target*0.9,`Unexpected cap at ${hz} Hz: ${fps}, target ${target}`);
    }
    assert(pacing.find(p=>p.hz===360).fps>240,'No residual 240 FPS cap');
    console.log('PASS uncapped Pacer with simulated display clocks:',pacing);
    await page.waitForTimeout(2200);
    console.log(`Steady presentation (${size}):`,await page.getByRole('status').textContent());
    assert.deepEqual([...new Set(modelRequests.map(url=>url.slice(remoteBase.length)))].sort(),lightNames.toSorted(),'Only the selected light model and WASM should download');
    assert.equal(await page.locator('#source').getAttribute('src'),original);
    const controls=page.locator('.iptv-framegen-controls');
    const frame=page.locator('.iptv-player-frame');
    await page.evaluate(()=>{
      const v=document.getElementById('source');
      window.__seekSlider=document.querySelector('[aria-label="Tua video"]');
      window.__seekControlFlashes=[];
      window.__seekObserver=new MutationObserver(records=>{
        for(const r of records) {
          if(r.type==='attributes'&&r.target===v&&r.attributeName==='controls')window.__seekControlFlashes.push('native controls changed');
          for(const n of r.removedNodes)if(n===window.__seekSlider||n.contains?.(window.__seekSlider))window.__seekControlFlashes.push('seek slider unmounted');
        }
      });
      window.__seekObserver.observe(v.parentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['controls']});
    });
    await page.locator('#source').evaluate(v=>{v.currentTime=1;});
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    const seek=page.getByRole('slider',{name:'Tua video'});
    await seek.focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>!document.getElementById('source').seeking&&!document.querySelector('canvas').hidden);
    assert(await seek.evaluate(s=>s===window.__seekSlider&&document.activeElement===s),'Keyboard seeking must retain the slider and focus');
    await seek.fill('8');
    await page.waitForFunction(()=>!document.getElementById('source').seeking&&!document.querySelector('canvas').hidden);
    assert(Math.abs(await page.locator('#source').evaluate(v=>v.currentTime)-8)<2,'Seeking must reach the requested position');
    assert.deepEqual(await page.evaluate(()=>{window.__seekObserver.disconnect();return window.__seekControlFlashes;}),[],'Seeking must never flash native controls or remount the slider');
    await page.locator('#source').evaluate(v=>{v.currentTime=1;});
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    await page.getByRole('switch').focus();
    console.log('PASS repeated VOD seeking keeps custom controls, slider identity, keyboard focus and target position');
    await frame.hover({position:{x:150,y:80}});
    await page.waitForFunction(()=>document.querySelector('.iptv-framegen-controls')?.dataset.visible==='false');
    assert.equal(await controls.evaluate(c=>getComputedStyle(c).pointerEvents),'none');
    await frame.hover({position:{x:180,y:100}});
    assert.equal(await controls.getAttribute('data-visible'),'true');
    await page.getByRole('button',{name:'Tạm dừng',exact:true}).hover();
    await page.waitForTimeout(2800);
    assert.equal(await controls.getAttribute('data-visible'),'true','Hovered controls must remain visible');
    await frame.hover({position:{x:150,y:80}});
    await page.waitForFunction(()=>document.querySelector('.iptv-framegen-controls')?.dataset.visible==='false');
    await page.getByRole('switch').focus();
    await page.keyboard.press('Shift+Tab');
    assert(await page.getByRole('button',{name:'Toàn màn hình',exact:true}).evaluate(b=>document.activeElement===b));
    await page.waitForTimeout(2800);
    assert.equal(await controls.getAttribute('data-visible'),'true','Keyboard-focused controls must remain visible');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('.iptv-framegen-controls')?.dataset.visible==='false');
    await frame.hover({position:{x:180,y:100}});
    console.log('PASS controls auto-hide, reveal on mouse movement, hover and keyboard focus protection');
    await page.getByRole('button',{name:'Tạm dừng',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('source').paused&&!document.getElementById('source').controls&&document.querySelector('canvas').hidden);
    assert(await page.getByRole('button',{name:'Phát',exact:true}).isVisible(),'Paused playback retains the custom controls');
    await page.locator('#source').evaluate(v=>v.play());
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    await page.evaluate(()=>{window.__resizeCanvas=document.querySelector('canvas');});
    const beforeResizeRequests=modelRequests.length;
    await page.setViewportSize({width:800,height:800});
    assert(await page.locator('canvas').evaluate(c=>!c.hidden&&c===window.__resizeCanvas),'Narrowing the viewport must retain the rendering surface');
    assert(await page.locator('#source').evaluate(v=>!v.paused&&!v.controls));
    await page.setViewportSize({width:1280,height:800});
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    assert.equal(modelRequests.length,beforeResizeRequests,'Viewport resizing must not restart model downloads');
    const lightDownloads=modelRequests.length;
    for(const factor of [3,4,2]) {
      await page.getByLabel('Hệ số khung hình').selectOption(String(factor));
      await page.waitForFunction(f=>!document.querySelector('canvas').hidden&&window.__framegenMode?.factor===f,factor);
      assert.equal(await page.locator('#source').getAttribute('src'),original);
    }
    assert.equal(modelRequests.length,lightDownloads,'Factor changes must not redownload the model');
    await page.getByLabel('Model framegen').selectOption('fg2');
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden&&window.__framegenModel==='FlyHighFG2');
    assert.deepEqual([...new Set(modelRequests.map(url=>url.slice(remoteBase.length)))].sort(),externalNames.toSorted());
    await page.getByLabel('Model framegen').selectOption('fg2s');
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden&&window.__framegenModel==='FlyHighFG2s');
    assert.equal(await page.locator('#source').getAttribute('src'),original);
    console.log('PASS 2x/3x/4x reach the Pacer, both real models run, factor/model switching keeps the source');
    await page.getByRole('switch').click();await native(page);
    console.log('PASS actual neural frame generation on decoded video, pause/resume, off and original source retained');

    // Browser device emulation exercises mobile UA, touch input and narrow
    // layout, using the host GPU; it does not measure a physical phone's speed.
    const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
      userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'});
    await start(mobile);
    const mobileSource=await mobile.locator('#source').getAttribute('src');
    await mobile.getByRole('switch').tap();
    await mobile.waitForFunction(()=>!document.querySelector('canvas').hidden,{},{timeout:60000});
    await mobile.getByRole('status').filter({hasText:/Framegen 2×:.*Đích \d+ FPS.*Nhịp trình duyệt \d+ Hz/}).waitFor();
    assert(await mobile.evaluate(()=>innerWidth<900&&/Android/.test(navigator.userAgent)&&!matchMedia('(hover: hover)').matches));
    const mobileFrame=mobile.locator('.iptv-player-frame');
    await mobileFrame.tap({position:{x:120,y:90}});
    await mobile.getByRole('button',{name:'Tạm dừng',exact:true}).tap();
    await mobile.waitForFunction(()=>document.getElementById('source').paused&&!document.getElementById('source').controls);
    await mobile.getByRole('button',{name:'Phát',exact:true}).tap();
    await mobile.waitForFunction(()=>!document.querySelector('canvas').hidden);
    await mobile.waitForFunction(()=>document.querySelector('.iptv-framegen-controls')?.dataset.visible==='false');
    await mobileFrame.tap({position:{x:120,y:90}});
    assert.equal(await mobile.locator('.iptv-framegen-controls').getAttribute('data-visible'),'true','Touch must reveal hidden controls');
    const mobileSeek=mobile.getByRole('slider',{name:'Tua video'});
    await mobile.evaluate(()=>{window.__mobileSlider=document.querySelector('[aria-label="Tua video"]');});
    await mobileSeek.tap();
    await mobile.waitForFunction(()=>!document.getElementById('source').seeking&&!document.querySelector('canvas').hidden);
    assert(await mobileSeek.evaluate(s=>s===window.__mobileSlider&&!document.getElementById('source').controls),'Touch seeking keeps the same custom slider');
    await mobile.waitForFunction(()=>document.querySelector('.iptv-framegen-controls')?.dataset.visible==='false');
    await mobile.setViewportSize({width:844,height:390});
    assert(await mobile.locator('canvas').evaluate(c=>!c.hidden));
    assert.equal(await mobile.locator('#source').getAttribute('src'),mobileSource);
    await mobile.getByRole('switch').tap();await native(mobile);
    await mobile.close();
    console.log('PASS mobile UA/narrow layout, actual GPU inference, touch pause/resume/seek/auto-hide and rotation');

    const downloads=modelRequests.length;
    await page.getByRole('switch').click();
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    await page.getByRole('switch').click();await native(page);
    assert.equal(modelRequests.length,downloads,'Re-enabling must reuse verified in-memory assets');
    await start(page);await page.getByRole('switch').click();
    await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
    await page.getByRole('switch').click();await native(page);
    assert.equal(modelRequests.length,downloads,'Reloading must reuse persistent browser asset cache');
    console.log('PASS direct owned GitHub download, in-memory reuse and persistent cache after page reload');

    const badModel=await browser.newPage();
    await badModel.route(remoteBase+'flyhighfg2s.bin',r=>r.fulfill({status:404,headers:{'access-control-allow-origin':'*'},body:'missing'}));
    await start(badModel);await badModel.getByRole('switch').click();
    await badModel.getByRole('status').filter({hasText:'Không khởi tạo được'}).waitFor();await native(badModel);
    console.log('PASS missing model preserves native playback');

    const corrupt=await browser.newPage();
    await corrupt.route(remoteBase+'flyhighfg2s.bin',r=>r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'wrong model bytes'}));
    await start(corrupt);await corrupt.getByRole('switch').click();
    await corrupt.getByRole('status').filter({hasText:'Không khởi tạo được'}).waitFor();await native(corrupt);
    console.log('PASS invalid distribution SHA-256 is rejected without interrupting native playback');

    const blocked=await browser.newPage();
    await start(blocked);
    await blocked.locator('#source').evaluate(async(v,url)=>{v.src=url;await v.play();},`http://127.0.0.1:${media.address().port}/video.webm`);
    await blocked.getByRole('switch').click();
    await blocked.getByRole('status').filter({hasText:'Framegen không khả dụng'}).waitFor();await native(blocked);
    console.log('PASS cross-origin frame access blocked: original playback remains visible');

    const loading=await browser.newPage();let held;
    await loading.route(remoteBase+'graph2s.json',r=>{held=r;});
    await start(loading);
    const requested=loading.waitForRequest(remoteBase+'graph2s.json');
    await loading.getByRole('switch').click();await requested;
    await loading.getByRole('switch').click();
    await held.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:external.get('graph2s.json')});
    await native(loading);
    console.log('PASS disable during model loading cancels the pending pipeline');
  } else {
    assert.notEqual(process.env.FRAMEGEN_REQUIRE_GPU,'1','WebGPU required for this run');
    console.log('SKIP neural inference: no hardware WebGPU adapter in this environment; fallback checks passed');
  }
} finally {await browser?.close();await server.close();media.closeAllConnections();await new Promise(r=>media.close(r));await rm(clipPath,{force:true});}
