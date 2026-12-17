import { useEffect, useRef, useState, type RefObject } from "react";
import { createFramegenRuntime, hasFramegenGpu, type FrameGenerationState } from "./framegenRuntime";
import { useVideoControlsVisibility } from "./useVideoControlsVisibility";
import type { FramegenModel, FramegenMultiplier } from "./framegenOptions";

export function VideoFrameGenerator({ videoRef, enabled, sourceKey, onState, colorClass, multiplier = 2, model = "fg2s" }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  multiplier?: FramegenMultiplier;
  model?: FramegenModel;
  sourceKey: string;
  onState?: (state: FrameGenerationState) => void;
  colorClass: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const surfaceKey = `${enabled}|${sourceKey}|${multiplier}|${model}`;
  const [renderedKey, setRenderedKey] = useState<string | null>(null);
  const [controlsKey, setControlsKey] = useState<string | null>(null);
  const active = renderedKey === surfaceKey;
  const controlsActive = controlsKey === surfaceKey;
  const controlsVisible = useVideoControlsVisibility(videoRef, controlsRef, controlsActive);
  const [paused, setPaused] = useState(true);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const notify = useRef(onState); notify.current = onState;

  useEffect(() => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas) return;
    const desktop = window.matchMedia("(min-width: 901px)");
    let stopped = false, attempted = "", sequence = 0;
    let abort: AbortController | undefined;
    let runtime: Awaited<ReturnType<typeof createFramegenRuntime>> | undefined;
    let last: FrameGenerationState | undefined;
    function report(state: FrameGenerationState) {
      if (stopped) return;
      if (!last || last.active !== state.active || last.ready !== state.ready || last.message !== state.message) {
        last = state;
        const key = `${enabled}|${sourceKey}|${multiplier}|${model}`;
        setRenderedKey(state.active ? key : null);
        setControlsKey(state.active || state.ready ? key : null);
        notify.current?.(state);
      }
    }
    function stop() { sequence++; abort?.abort(); runtime?.dispose(); runtime = undefined; }
    function update() {
      if (stopped) return;
      if (!enabled) { stop(); report({ active: false, message: "" }); return; }
      if (!desktop.matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
        attempted = ""; stop(); report({ active: false, message: "Framegen chỉ dùng trên máy tính ở giao diện rộng." }); return;
      }
      if (video!.mediaKeys) {
        attempted = ""; stop(); report({ active: false, message: "Nguồn EME/DRM không hỗ trợ framegen. Đang phát video gốc." }); return;
      }
      if (!hasFramegenGpu() || typeof video!.requestVideoFrameCallback !== "function") {
        stop(); report({ active: false, message: "Trình duyệt chưa hỗ trợ WebGPU/framegen. Đang phát video gốc." }); return;
      }
      if (video!.readyState < 2 || !video!.videoWidth || !video!.videoHeight) {
        attempted = ""; stop(); report({ active: false, message: "Framegen đang chờ video…" }); return;
      }
      const size = `${video!.videoWidth}|${video!.videoHeight}`;
      if (attempted === size) return;
      stop(); attempted = size;
      abort = new AbortController(); const signal = abort.signal, run = sequence;
      report({ active: false, message: "Đang tải model framegen…" });
      void createFramegenRuntime(video!, canvas!, signal, (state) => {
        if (run === sequence && !signal.aborted) report(state);
      }, { multiplier, model }).then((result) => {
        if (stopped || signal.aborted || run !== sequence) result.dispose(); else runtime = result;
      }).catch(() => {
        if (!stopped && !signal.aborted && run === sequence) report({ active: false, message: "Không khởi tạo được framegen trên GPU này. Đang phát video gốc." });
      });
    }
    const events = ["loadedmetadata", "loadeddata", "resize", "emptied", "encrypted"];
    events.forEach((event) => video.addEventListener(event, update));
    desktop.addEventListener("change", update); update();
    return () => {
      stopped = true; stop(); events.forEach((event) => video.removeEventListener(event, update));
      desktop.removeEventListener("change", update);
    };
  }, [enabled, sourceKey, videoRef, multiplier, model]);

  // Only the rendering surface changes. Playback, sound and recovery still
  // belong to the original video element, so settings do not reload the stream.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !controlsActive) return;
    const frame = video.parentElement;
    const oldControls = video.controls;
    video.controls = false; frame?.classList.add("iptv-framegen-active");
    const sync = () => { setPaused(video.paused); setPosition(video.currentTime); setDuration(video.duration); };
    sync();
    video.addEventListener("play", sync); video.addEventListener("pause", sync);
    video.addEventListener("timeupdate", sync); video.addEventListener("durationchange", sync);
    video.addEventListener("seeking", sync); video.addEventListener("seeked", sync);
    return () => {
      video.controls = oldControls; frame?.classList.remove("iptv-framegen-active");
      video.removeEventListener("play", sync); video.removeEventListener("pause", sync);
      video.removeEventListener("timeupdate", sync); video.removeEventListener("durationchange", sync);
      video.removeEventListener("seeking", sync); video.removeEventListener("seeked", sync);
    };
  }, [controlsActive, videoRef]);

  return <>
    <canvas key={surfaceKey} ref={canvasRef} className={`iptv-framegen-canvas${colorClass}`} hidden={!active} aria-label="Video nội suy khung hình" />
    {controlsActive && <div ref={controlsRef} className="iptv-framegen-controls" data-visible={controlsVisible}>
      <button type="button" aria-label={paused ? "Phát" : "Tạm dừng"} onClick={() => {
        const v = videoRef.current;
        if (v?.paused) void v.play().catch(() => {}); else v?.pause();
      }}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        {paused ? <path d="M7 4v16l13-8Z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
      </svg></button>
      {Number.isFinite(duration) && duration > 0 ? <input type="range" min={0} max={duration} step={0.1}
        aria-label="Tua video" value={Math.min(position, duration)} onChange={(e) => {
          const target = Number(e.target.value);
          setPosition(target);
          if (videoRef.current) videoRef.current.currentTime = target;
        }} />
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
