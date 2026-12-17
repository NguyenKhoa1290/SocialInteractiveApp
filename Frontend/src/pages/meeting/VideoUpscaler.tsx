import { useEffect, useRef, useState, type RefObject } from "react";
import { type UpscaleResolution, type UpscaleState } from "./upscaleSizing";
import { createFsrcnnRenderer, loadFsrcnnSource } from "./fsrcnnRenderer";

export function VideoUpscaler({ videoRef, enabled, target, sourceKey, onState, colorClass }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  target: UpscaleResolution;
  sourceKey: string;
  onState?: (state: UpscaleState) => void;
  colorClass: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceKey = `${enabled}|${target}|${sourceKey}`;
  const [renderedKey, setRenderedKey] = useState<string | null>(null);
  const active = renderedKey === surfaceKey;
  const [paused, setPaused] = useState(true);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const notify = useRef(onState); notify.current = onState;

  useEffect(() => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas) return;
    let stopped = false, failed = false, frameId: number | undefined, raf = 0, lastTime = -1;
    let lastReport: UpscaleState | undefined;
    let renderer: ReturnType<typeof createFsrcnnRenderer> | undefined;
    let initializing = false;
    function report(isActive: boolean, message: string) {
      if (stopped) return;
      setRenderedKey(isActive ? `${enabled}|${target}|${sourceKey}` : null);
      const next = { active: isActive, message, sourceWidth: video!.videoWidth, sourceHeight: video!.videoHeight };
      if (!lastReport || next.active !== lastReport.active || next.message !== lastReport.message
        || next.sourceWidth !== lastReport.sourceWidth || next.sourceHeight !== lastReport.sourceHeight) {
        lastReport = next; notify.current?.(next);
      }
    }
    function cancelFrame() {
      if (frameId !== undefined) video!.cancelVideoFrameCallback?.(frameId);
      cancelAnimationFrame(raf); frameId = undefined;
    }
    function fail() {
      failed = true; cancelFrame(); renderer?.dispose(); renderer = undefined;
      report(false, "Không thể xử lý khung hình trên nguồn hoặc thiết bị này. Đang phát video gốc.");
    }
    function draw() {
      if (stopped) return;
      if (!enabled) { report(false, ""); return; }
      if (!video!.videoWidth || !video!.videoHeight) {
        report(false, "Đang chờ khung hình để nâng độ phân giải…"); return;
      }
      if (failed) { report(false, lastReport?.message ?? ""); return; }
      if (video!.readyState < 2) { report(false, "Đang chờ khung hình để nâng độ phân giải…"); return; }
      if (document.hidden) return;
      if (video!.videoHeight >= target) {
        report(false, "Độ phân giải nguồn đã đạt mức đích. Đang phát video gốc."); return;
      }
      // CDM output can be an all-black texture with NO WebGL error (also with
      // ClearKey on Chrome). Keep the original protected surface visible rather
      // than hiding it behind a canvas that appears to have rendered correctly.
      if (video!.mediaKeys) {
        report(false, "Nguồn đang dùng EME/DRM; FSRCNNX không áp dụng để tránh màn hình đen. Đang phát video gốc."); return;
      }
      if (!renderer) {
        if (!initializing) {
          initializing = true;
          report(false, "Đang tải bộ xử lý FSRCNNX 8-0-4-1…");
          void loadFsrcnnSource().then((model) => {
            if (stopped || failed) return;
            renderer = createFsrcnnRenderer(canvas!, model);
            update();
          }).catch(() => { if (!stopped) fail(); });
        }
        return;
      }
      try {
        const size = renderer.draw(video!, video!.videoWidth, video!.videoHeight, target);
        if (!size) report(false, "Đang phát video gốc theo giới hạn của GPU.");
        else report(true, `FSRCNNX 8-0-4-1: ${video!.videoWidth} × ${video!.videoHeight} → ${size.width} × ${size.height}`);
      } catch { fail(); }
    }
    function schedule() {
      cancelFrame();
      if (stopped || failed || !enabled) return;
      if (typeof video!.requestVideoFrameCallback === "function") {
        frameId = video!.requestVideoFrameCallback(() => { draw(); schedule(); });
      } else {
        raf = requestAnimationFrame(() => {
          if (video!.currentTime !== lastTime) { lastTime = video!.currentTime; draw(); }
          schedule();
        });
      }
    }
    function update() { draw(); schedule(); }
    function lost(e: Event) { e.preventDefault(); fail(); }
    report(false, enabled ? "Đang chờ khung hình để nâng độ phân giải…" : "");
    canvas.addEventListener("webglcontextlost", lost);
    video.addEventListener("loadedmetadata", update); video.addEventListener("emptied", update);
    video.addEventListener("encrypted", update);
    video.addEventListener("loadeddata", update); video.addEventListener("seeked", update);
    video.addEventListener("resize", update); document.addEventListener("visibilitychange", update);
    update();
    return () => {
      stopped = true; cancelFrame();
      canvas.removeEventListener("webglcontextlost", lost);
      video.removeEventListener("loadedmetadata", update); video.removeEventListener("emptied", update);
      video.removeEventListener("encrypted", update);
      video.removeEventListener("loadeddata", update); video.removeEventListener("seeked", update);
      video.removeEventListener("resize", update); document.removeEventListener("visibilitychange", update);
      renderer?.dispose();
    };
  }, [enabled, target, sourceKey, videoRef]);

  // Only the rendering surface changes. Playback, sound and recovery still
  // belong to the original video element, so settings do not reload the stream.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;
    const frame = video.parentElement;
    const oldControls = video.controls;
    video.controls = false; frame?.classList.add("iptv-fsr-active");
    const sync = () => { setPaused(video.paused); setPosition(video.currentTime); setDuration(video.duration); };
    sync();
    video.addEventListener("play", sync); video.addEventListener("pause", sync);
    video.addEventListener("timeupdate", sync); video.addEventListener("durationchange", sync);
    return () => {
      video.controls = oldControls; frame?.classList.remove("iptv-fsr-active");
      video.removeEventListener("play", sync); video.removeEventListener("pause", sync);
      video.removeEventListener("timeupdate", sync); video.removeEventListener("durationchange", sync);
    };
  }, [active, videoRef]);

  return <>
    <canvas key={surfaceKey} ref={canvasRef} className={`iptv-fsr-canvas${colorClass}`} hidden={!active} aria-label="Video nâng độ phân giải FSRCNNX 8-0-4-1" />
    {active && <div className="iptv-fsr-controls">
      <button type="button" aria-label={paused ? "Phát" : "Tạm dừng"} onClick={() => {
        const v = videoRef.current;
        if (v?.paused) void v.play().catch(() => {}); else v?.pause();
      }}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        {paused ? <path d="M7 4v16l13-8Z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
      </svg></button>
      {Number.isFinite(duration) && duration > 0 ? <input type="range" min={0} max={duration} step={0.1}
        aria-label="Tua video" value={Math.min(position, duration)} onChange={(e) => { if (videoRef.current) videoRef.current.currentTime = Number(e.target.value); }} />
        : <span>Trực tiếp</span>}
      <button type="button" aria-label="Toàn màn hình" onClick={() => {
        const frame = videoRef.current?.parentElement;
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        else void frame?.requestFullscreen?.().catch(() => {});
      }}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
      </svg></button>
    </div>}
  </>;
}
