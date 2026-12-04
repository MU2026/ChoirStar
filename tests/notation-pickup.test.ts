import { DOMParser } from "@xmldom/xmldom";
import { expect, it } from "vitest";
import { importNwc } from "../src/nwc";
import { notationBar } from "../src/notation";

it("engraves a short NWC pickup without filling it with rests or changing its meter", async () => {
  const input = `!NoteWorthyComposer(2.75)
|AddStaff|Name:Voice
|Clef|Type:Treble
|TimeSig|Signature:4/4
|Note|Dur:4th|Pos:0
|Bar
|Note|Dur:Whole|Pos:1
!NoteWorthyComposer-End`;
  const piece = await importNwc(
    new TextEncoder().encode(input).buffer,
    "pickup.nwctxt",
    (text) =>
      new DOMParser().parseFromString(
        text,
        "application/xml",
      ) as unknown as Document,
  );
  expect(piece.bars[0]).toMatchObject({ start: 0, end: 960, meter: [4, 4] });
  expect(piece.parts[0].notes[1].tick).toBe(960);
  const cell = notationBar(piece, piece.parts[0], 0, 300);
  expect(cell.svg).not.toContain('data-event-kind="rest"');
  expect(cell.svg.match(/data-event-kind="note"/g)).toHaveLength(1);
  expect(cell.clef).toContain('data-music-symbol="digit4"');
  expect(cell.svg).toContain('data-beat-anchors="0.000000,1.000000"');
  for (const tick of [0, 240, 480, 960])
    expect(cell.tickAtX(cell.x(tick))).toBeCloseTo(tick);
});

it("preserves real silence inside a short bar and does not invent silence after it", async () => {
  const { demoPiece } = await import("../src/model");
  const piece = demoPiece();
  piece.source = "nwc";
  piece.bars = [{ start: 0, end: piece.ppq, meter: [4, 4] }];
  piece.end = piece.ppq;
  const part = piece.parts[0];
  part.notes = [
    { ...part.notes[0], tick: piece.ppq / 2, length: piece.ppq / 2 },
  ];
  const svg = notationBar(piece, part, 0, 300).svg;
  expect(svg.match(/data-event-kind="rest"/g)).toHaveLength(1);
  expect(svg.match(/data-event-kind="note"/g)).toHaveLength(1);
});
