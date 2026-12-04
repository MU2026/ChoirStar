import { useEffect, useRef } from "react";

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;

/** Clamp to the menu slider's range and its 5% steps. */
export function zoomStep(value: number) {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 20) / 20;
}

/** Trackpad pinches arrive as ctrl+wheel; deltaY < 0 spreads the fingers. */
export function wheelZoom(raw: number, deltaY: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, raw * Math.exp(-deltaY / 100)));
}

type GestureEvent = UIEvent & { scale: number };

/**
 * Pinch to zoom the current view instead of the whole page. Covers trackpad
 * pinches (ctrl+wheel in Chrome/Firefox, gesture events in Safari) and
 * two-finger touch pinches. Zoom stays a view setting, as in the Zoom menu.
 */
export function usePinchZoom(zoom: number, setZoom: (zoom: number) => void) {
  const current = useRef({ zoom, setZoom });
  current.current = { zoom, setZoom };
  // Gesture events arrive faster than React renders, so track the zoom last
  // requested here; the unrounded value lets small deltas accumulate.
  const requested = useRef(zoom);
  const raw = useRef(zoom);
  if (zoom !== requested.current) {
    // Changed elsewhere, for example by the Zoom menu or a view switch.
    requested.current = zoom;
    raw.current = zoom;
  }
  useEffect(() => {
    let start = 0;
    let startDistance = 0;
    const apply = (value: number) => {
      const next = zoomStep(value);
      if (next === requested.current) return;
      requested.current = next;
      current.current.setZoom(next);
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      raw.current = wheelZoom(raw.current, event.deltaY);
      apply(raw.current);
    };
    const distance = (touches: TouchList) =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
      );
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      start = requested.current;
      startDistance = distance(event.touches);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !startDistance) return;
      event.preventDefault();
      raw.current = (start * distance(event.touches)) / startDistance;
      apply(raw.current);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) startDistance = 0;
    };
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      start = requested.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      raw.current = start * (event as GestureEvent).scale;
      apply(raw.current);
    };
    const passive = { passive: false } as const;
    window.addEventListener("wheel", onWheel, passive);
    window.addEventListener("touchstart", onTouchStart, passive);
    window.addEventListener("touchmove", onTouchMove, passive);
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    window.addEventListener("gesturestart", onGestureStart, passive);
    window.addEventListener("gesturechange", onGestureChange, passive);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("gesturestart", onGestureStart);
      window.removeEventListener("gesturechange", onGestureChange);
    };
  }, []);
}
