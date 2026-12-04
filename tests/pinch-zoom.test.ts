import { expect, it } from "vitest";
import { wheelZoom, zoomStep } from "../src/pinch-zoom";

it("keeps pinch zoom on the Zoom menu's 5% steps between 50% and 200%", () => {
  expect(zoomStep(1.234)).toBe(1.25);
  expect(zoomStep(0.1)).toBe(0.5);
  expect(zoomStep(3)).toBe(2);
});

it("zooms in when trackpad fingers spread and accumulates small deltas", () => {
  // Spreading the fingers sends negative deltaY.
  expect(wheelZoom(1, -10)).toBeGreaterThan(1);
  expect(wheelZoom(1, 10)).toBeLessThan(1);
  let raw = 1;
  for (let i = 0; i < 5; i++) raw = wheelZoom(raw, -1);
  // Each tiny delta alone rounds back to 100%, but together they count.
  expect(zoomStep(wheelZoom(1, -1))).toBe(1);
  expect(zoomStep(raw)).toBe(1.05);
  expect(wheelZoom(1.99, -50)).toBe(2);
});
