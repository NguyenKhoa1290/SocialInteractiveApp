// Callimeet host for the separately licensed FlyHigh engine / FlyHighFG2s.
// The engine handles neural inference and pacing; playback/audio stay on <video>.
import { loadFramegenAsset } from "./framegenAssets";
import { FRAMEGEN_MODELS, type FramegenOptions } from "./framegenOptions";
export type FrameGenerationState = { active: boolean; ready?: boolean; message: string };
export function hasFramegenGpu() { return Boolean((navigator as Navigator & { gpu?: unknown }).gpu); }
type Request = { id: number; t: number; due_ms: number };
type Frame = { source: number } | { output: number };
type Tick = { present?: { frame: Frame; mid: boolean }; generate: Request[] };
const base = `${import.meta.env.BASE_URL}framegen/`;
let modules: Promise<{ fh: Awaited<ReturnType<typeof importVendor>>; adapters: Awaited<ReturnType<typeof importVendor>> }> | undefined;
function importVendor(path: string) { return import(/* @vite-ignore */ `${base}${path}`); }
function loadModules(wasm: ArrayBuffer) {
  modules ??= Promise.all([importVendor("flyhigh_web.js"), importVendor("adapters.js")])
    .then(async ([fh, adapters]) => { await fh.default({ module_or_path: wasm }); return { fh, adapters }; })
    .catch((err) => { modules = undefined; throw err; });
  return modules;
}

export async function createFramegenRuntime(video: HTMLVideoElement, canvas: HTMLCanvasElement,
  signal: AbortSignal, onState: (state: FrameGenerationState) => void, options: FramegenOptions) {
  if (!hasFramegenGpu() || typeof video.requestVideoFrameCallback !== "function") throw new Error("WebGPU unavailable");
  const check = () => { if (signal.aborted) throw new DOMException("Aborted", "AbortError"); };
  const text = new TextDecoder();
  const selected = FRAMEGEN_MODELS[options.model];
  const [{ fh, adapters }, weights, manifest, graph] = await Promise.all([
    loadFramegenAsset("flyhigh_web_bg.wasm", signal).then(loadModules), loadFramegenAsset(selected.weights, signal),
    loadFramegenAsset(selected.manifest, signal).then((bytes) => text.decode(bytes)),
    loadFramegenAsset(selected.graph, signal).then((bytes) => text.decode(bytes)),
  ]);
  check();
  const engine = await fh.FhEngine.create({});
  const device = engine.device();
  let model: ReturnType<typeof engine.loadModel> | undefined;
  let stream: ReturnType<typeof engine.stream> | undefined;
  let pacer: InstanceType<typeof fh.FhPacer> | undefined;
  let ticks: InstanceType<typeof adapters.TickSource> | undefined;
  let presenter: InstanceType<typeof adapters.CanvasPresenter> | undefined;
  let nudge: InstanceType<typeof adapters.ReadbackNudge> | undefined;
  let frameId: number | undefined, stopped = false, previous = -1, busy: Promise<void> | undefined;
  let recent: number[] = [], epoch = 0;
  const freeAt = new Array<number>(8).fill(0);
  let since = performance.now(), sourceCount = video.getVideoPlaybackQuality().totalVideoFrames;
  let presents = 0, mids = 0, slowWindows = 0, showing = false, controlsReady = false;
  const note = (active: boolean, message: string, ready = active) => { if (!stopped && !signal.aborted) onState({ active, ready, message }); };
  const off: (() => void)[] = [];
  function dispose() {
    if (stopped) return;
    stopped = true;
    if (frameId !== undefined) video.cancelVideoFrameCallback(frameId);
    ticks?.stop(); nudge?.hold(false); off.forEach((fn) => fn());
    void Promise.resolve(busy).catch(() => {}).then(() => device.queue.onSubmittedWorkDone()).catch(() => {})
      .finally(() => {
        presenter?.ctx?.unconfigure(); stream?.free(); pacer?.free(); model?.free(); engine.free(); device.destroy();
      });
  }
  function fail() {
    note(false, "Framegen không khả dụng trên nguồn hoặc GPU này. Đang phát video gốc."); dispose();
  }
  signal.addEventListener("abort", dispose, { once: true });
  off.push(() => signal.removeEventListener("abort", dispose));
  try {
    check();
    model = engine.loadModel(graph, manifest, new Uint8Array(weights));
    // Keep the decoded source dimensions; allocation failures use native playback.
    const width = video.videoWidth, height = video.videoHeight;
    canvas.width = width; canvas.height = height;
    stream = engine.stream(model, { width, height, internal: [512, 288], k: 1, fastRender: true,
      linearT: true, render: "bilinear", staticProtection: true }, { mode: "realtime", inputs: 12, outputs: 8 });
    // Null disables the fixed FPS ceiling; display ticks still cap presentation.
    pacer = new fh.FhPacer({ ...adapters.pacerDefaults(), mode: { factor: options.multiplier }, fpsLimit: null, limitToDisplay: true });
    nudge = new adapters.ReadbackNudge(device);
    const source = new adapters.VideoSource(device, stream);
    presenter = new adapters.CanvasPresenter(device, canvas, stream);
    const costs = new adapters.CostSampler(pacer, nudge);
    const lost = () => fail();
    device.addEventListener("uncapturederror", lost); off.push(() => device.removeEventListener("uncapturederror", lost));
    void device.lost.then(() => { if (!stopped) fail(); });

    function generate(now: number, requests: Request[]) {
      for (const request of requests) {
        const out = freeAt.findIndex((at) => at <= now);
        if (out < 0) { pacer.skipped(request.id); continue; }
        freeAt[out] = Math.max(now, request.due_ms) + 250;
        if (costs.generate(stream, request, out)) pacer.generated(now, request.id, out);
        else { pacer.skipped(request.id); freeAt[out] = 0; }
      }
    }
    function reset() {
      if (stopped) return;
      epoch++; pacer.reset(performance.now()); stream.reset(); previous = -1; recent = []; freeAt.fill(0);
      since = performance.now(); sourceCount = video.getVideoPlaybackQuality().totalVideoFrames;
      presents = 0; mids = 0; slowWindows = 0; showing = false;
      // Show the current native frame while rebuilding the timeline, retaining
      // the same controls and focused seek slider throughout the transition.
      note(false, "Framegen đang chờ các khung hình mới…", controlsReady);
    }
    function onTick(now: number, tick: Tick) {
      if (stopped || video.paused || video.seeking || document.hidden) return;
      try {
        if (tick.present) {
          presenter.present(tick.present.frame);
          if ("output" in tick.present.frame) freeAt[tick.present.frame.output] = 0;
          presents++; if (tick.present.mid) {
            mids++; if (!showing) { showing = true; controlsReady = true; note(true, `Framegen ${options.multiplier}× · ${selected.label} đang chạy…`); }
          }
        }
        generate(now, tick.generate);
        if (now - since >= 1000) {
          const seconds = (now - since) / 1000;
          const decoded = video.getVideoPlaybackQuality().totalVideoFrames;
          const sourceFrames = Math.max(0, decoded - sourceCount);
          if (mids > 0) {
            const report = pacer.report();
            const sourceFps = Math.round(sourceFrames / seconds);
            const desiredFps = Math.round((report.source_hz ?? sourceFps) * options.multiplier);
            // This is the browser's observed repaint cadence, not a claim about
            // the panel's advertised maximum refresh rate.
            const browserHz = report.display.measured ? Math.round(report.display.display_hz) : null;
            const targetFps = browserHz ? Math.min(desiredFps, browserHz) : desiredFps;
            const cadence = browserHz ? ` · Nhịp trình duyệt ${browserHz} Hz` : "";
            note(true, `Framegen ${options.multiplier}×: ${sourceFps} → ${Math.round(presents / seconds)} FPS · Đích ${targetFps} FPS${cadence}`);
          }
          slowWindows = sourceFrames > 5 && presents < sourceFrames * 0.8 ? slowWindows + 1 : 0;
          if (slowWindows >= 3) { note(false, "GPU không theo kịp framegen. Đang phát video gốc."); dispose(); return; }
          sourceCount = decoded; presents = 0; mids = 0; since = now;
        }
      } catch { fail(); }
    }
    async function capture(metadata: VideoFrameCallbackMetadata) {
      if (stopped || document.hidden || video.paused || video.seeking) return;
      if (video.mediaKeys) { fail(); return; }
      const now = performance.now(), pts = metadata.mediaTime * 1000, capturedEpoch = epoch;
      const slot = stream.nextInput(recent);
      if (slot < 0) return;
      source.write(slot, video);
      let kind = "motion", motion: number | undefined;
      if (previous >= 0) {
        const result = await nudge.wrap(stream.classify(previous, slot));
        if (stopped || epoch !== capturedEpoch) return;
        kind = result.kind; motion = result.motion;
      }
      generate(now, pacer.sourceFrame(now, { id: slot, ptsMs: pts, kind, motion }));
      const pushed = costs.push(stream, slot, pts);
      if (pushed.statsPending) await nudge.wrap(stream.stats());
      if (stopped || epoch !== capturedEpoch) return;
      previous = slot; recent.push(slot); if (recent.length > 8) recent.shift();
      generate(performance.now(), pacer.pairReady(performance.now()));
    }
    const frame = (_now: number, metadata: VideoFrameCallbackMetadata) => {
      if (stopped) return;
      if (busy) { frameId = video.requestVideoFrameCallback(frame); return; }
      busy = capture(metadata).catch(fail).finally(() => {
        busy = undefined;
        if (!stopped) frameId = video.requestVideoFrameCallback(frame);
      });
    };
    for (const [target, event] of [[video, "seeking"], [video, "pause"], [document, "visibilitychange"]] as const) {
      target.addEventListener(event, reset); off.push(() => target.removeEventListener(event, reset));
    }
    note(false, "Đang chuẩn bị model framegen trên GPU…");
    await adapters.warmUp(device, stream);
    check();
    if (stopped) throw new DOMException("Aborted", "AbortError");
    since = performance.now(); sourceCount = video.getVideoPlaybackQuality().totalVideoFrames;
    nudge.hold(true);
    ticks = new adapters.TickSource(pacer, onTick); ticks.start();
    frameId = video.requestVideoFrameCallback(frame);
    return { dispose };
  } catch (err) { dispose(); throw err; }
}
