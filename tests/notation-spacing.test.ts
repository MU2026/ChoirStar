import { DOMParser } from "@xmldom/xmldom";
import { expect, it } from "vitest";
import { importNwc } from "../src/nwc";
import { notationBar } from "../src/notation";
import { glyphs } from "../src/vendor/bravura/glyphs";
const parse = (text: string) =>
  new DOMParser().parseFromString(
    text,
    "application/xml",
  ) as unknown as Document;
// Ink boxes of the Bravura symbols in an engraved bar.
const symbols = (svg: string) =>
  [
    ...svg.matchAll(
      /data-music-symbol="(\w+)"[^>]*transform="translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+) ([-\d.e]+)\)"/g,
    ),
  ].map((m) => {
    const [l, b, r, t] = glyphs[m[1] as keyof typeof glyphs].bounds;
    const [tx, ty, sx, sy] = m.slice(2).map(Number);
    return {
      name: m[1],
      x0: tx + l * sx,
      x1: tx + r * sx,
      y0: ty + t * sy,
      y1: ty + b * sy,
    };
  });

it("leaves room for accidentals and keeps staves vertically aligned", async () => {
  const text = [
    "!NoteWorthyComposer(2.75)",
    '|SongInfo|Title:"Spacing"',
    // A flat right after a flagged sixteenth, then a natural after an eighth.
    '|AddStaff|Name:"Alto"\n|Clef|Type:Treble\n|TimeSig|Signature:3/4',
    "|Note|Dur:4th|Pos:-2\n|Rest|Dur:16th\n|Note|Dur:16th|Pos:-2\n|Note|Dur:8th|Pos:b-1\n|Note|Dur:8th|Pos:-2\n|Note|Dur:8th|Pos:n-1",
    // A different rhythm in another staff must not shift shared onsets.
    '|AddStaff|Name:"Bass"\n|Clef|Type:Bass\n|TimeSig|Signature:3/4',
    "|Note|Dur:4th|Pos:0\n|Note|Dur:4th|Pos:0\n|Note|Dur:4th|Pos:0",
    "!NoteWorthyComposer-End",
  ].join("\n");
  const piece = await importNwc(
    new TextEncoder().encode(text).buffer as ArrayBuffer,
    "spacing.nwctxt",
    parse,
  );
  const [alto, bass] = piece.parts.map((part) =>
    notationBar(piece, part, 0, 300),
  );
  for (const tick of [0, 960, 1920])
    expect(alto.x(tick)).toBeCloseTo(bass.x(tick), 6);
  const ink = symbols(alto.svg);
  const accidentals = ink.filter((s) => /^(flat|natural)$/.test(s.name));
  expect(accidentals).toHaveLength(2);
  for (const sign of accidentals)
    expect(
      ink.filter(
        (o) =>
          /^(black|flag|rest)/.test(o.name) &&
          o.x0 < sign.x1 &&
          o.x1 > sign.x0 &&
          o.y0 < sign.y1 &&
          o.y1 > sign.y0,
      ),
    ).toEqual([]);
});
