import { DOMParser } from "@xmldom/xmldom";
import { expect, it } from "vitest";
import { importNwc } from "../src/nwc";
import { notationBar } from "../src/notation";
const parse = (text: string) =>
  new DOMParser().parseFromString(
    text,
    "application/xml",
  ) as unknown as Document;
const triplet = async (clef: string, positions: number[]) => {
  const text = `!NoteWorthyComposer(2.75)\n|SongInfo|Title:"Triplets"\n|AddStaff|Name:"Voice"\n|Clef|Type:${clef}\n|TimeSig|Signature:4/4\n|Note|Dur:4th|Pos:0\n|Note|Dur:4th|Pos:0\n${positions.map((p) => `|Note|Dur:4th,Triplet|Pos:${p}`).join("\n")}\n!NoteWorthyComposer-End`;
  const piece = await importNwc(
    new TextEncoder().encode(text).buffer as ArrayBuffer,
    "triplets.nwctxt",
    parse,
  );
  const svg = notationBar(piece, piece.parts[0], 0, 300).svg;
  const [, start, line] =
    /<path d="M [\d.]+ ([\d.]+) L [\d.]+ ([\d.]+)[^"]*"[^>]*data-score-tuplet=/
      .exec(svg)!
      .map(Number);
  const number = /<text[^>]*data-score-tuplet-number[^>]*>3<\/text>/.test(svg);
  return { start, line, number };
};

it("draws a tuplet bracket on the stem side inside the visible staff band", async () => {
  // High bass notes have down stems: the bracket goes below and hooks up.
  const bass = await triplet("Bass", [1, 3, 5]);
  expect(bass.line).toBeGreaterThan(142);
  expect(bass.start).toBeLessThan(bass.line);
  expect(bass.line + 8).toBeLessThanOrEqual(177);
  expect(bass.number).toBe(true);
  // Low treble notes have up stems: the bracket stays above, within the crop.
  const treble = await triplet("Treble", [-2, -2, -2]);
  expect(treble.line).toBeLessThan(102);
  expect(treble.line - 8).toBeGreaterThanOrEqual(62);
  expect(treble.start).toBeGreaterThan(treble.line);
  expect(treble.number).toBe(true);
  // Mixed stems near the top line stay inside the crop instead of clipping.
  const tenor = await triplet("Treble", [0, 0, 2]);
  expect(tenor.line - 8).toBeGreaterThanOrEqual(62);
  expect(tenor.number).toBe(true);
});
