import { useEffect, useState, type RefObject } from "react";

const HIDE_AFTER_MS = 2500;

export function useVideoControlsVisibility(videoRef: RefObject<HTMLVideoElement | null>,
  controlsRef: RefObject<HTMLDivElement | null>, active: boolean) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const video = videoRef.current, controls = controlsRef.current, frame = video?.parentElement;
    if (!active || !video || !controls || !frame) return;
    const canHover = window.matchMedia("(hover: hover)");
    let timer: number | undefined, interacting = false;
    const clear = () => { window.clearTimeout(timer); timer = undefined; };
    const canHide = () => !video.paused && !video.ended && !video.seeking && !interacting
      && !(canHover.matches && controls.matches(":hover")) && !controls.querySelector(":focus-visible");
    function hide() {
      clear();
      if (!canHide()) return;
      setVisible(false); frame!.classList.add("iptv-framegen-idle");
    }
    function reveal() {
      clear(); setVisible(true); frame!.classList.remove("iptv-framegen-idle");
      if (!video!.paused && !video!.ended && !video!.seeking) timer = window.setTimeout(hide, HIDE_AFTER_MS);
    }
    function beginInteraction() { interacting = true; reveal(); }
    function endInteraction() {
      if (!interacting) return;
      interacting = false; reveal();
    }
    const listeners: [EventTarget, string, EventListener][] = [];
    function on(target: EventTarget, event: string, handler: EventListener) {
      target.addEventListener(event, handler); listeners.push([target, event, handler]);
    }
    on(frame, "pointermove", reveal); on(frame, "pointerenter", reveal);
    on(frame, "pointerdown", reveal); on(frame, "pointerleave", hide);
    on(frame, "keydown", reveal);
    on(controls, "pointerenter", reveal); on(controls, "pointerleave", reveal);
    on(controls, "focusin", reveal); on(controls, "focusout", reveal);
    on(controls, "pointerdown", beginInteraction);
    on(window, "pointerup", endInteraction); on(window, "pointercancel", endInteraction);
    for (const event of ["play", "pause", "seeking", "seeked", "ended"]) on(video, event, reveal);
    on(document, "fullscreenchange", reveal); on(document, "visibilitychange", reveal);
    reveal();
    return () => {
      clear(); listeners.forEach(([target, event, handler]) => target.removeEventListener(event, handler));
      frame.classList.remove("iptv-framegen-idle");
    };
  }, [active, controlsRef, videoRef]);
  return visible;
}
