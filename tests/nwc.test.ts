import { DOMParser } from "@xmldom/xmldom";
import { expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { importNwc, readNwcText, nwcToMusicXml } from "../src/nwc";
import { readNwcBinary } from "../src/nwc-binary";
import { parseBackup } from "../src/storage";
import { notationBar } from "../src/notation";
const parse = (text: string) =>
  new DOMParser().parseFromString(
    text,
    "application/xml",
  ) as unknown as Document;
const bytes = (text: string) =>
  new TextEncoder().encode(text).buffer as ArrayBuffer;
const score = (commands: string, name = "Test score") =>
  `!NoteWorthyComposer(2.75)\n|SongInfo|Title:"${name}"\n${commands}\n!NoteWorthyComposer-End`;
const staff = (notes: string, name = "Bass") =>
  `|AddStaff|Name:"${name}"\n|Clef|Type:Bass\n|TimeSig|Signature:4/4\n${notes}`;
it("engraves a tenor octave treble clef without changing sounding pitch or feedback alignment", async () => {
  const tenor = await importNwc(
    bytes(
      score(
        '|AddStaff|Name:"Tenor"\n|Clef|Type:Treble|OctaveShift:Octave Down\n|Note|Dur:Whole|Pos:0',
      ),
    ),
    "tenor.nwctxt",
    parse,
  );
  const treble = await importNwc(
    bytes(
      score(
        '|AddStaff|Name:"Treble"\n|Clef|Type:Treble\n|Note|Dur:Whole|Pos:0',
      ),
    ),
    "treble.nwctxt",
    parse,
  );
  const part = tenor.parts[0];
  expect(part.clef).toBe("treble");
  expect(part.clefOctaveChange).toBe(-1);
  expect(part.notes[0].midi).toBe(59);
  const rendered = notationBar(tenor, part, 0, 300);
  const normal = notationBar(treble, treble.parts[0], 0, 300);
  expect(rendered.clef).toContain('data-music-symbol="treble"');
  expect(rendered.clef).toContain('data-clef-octave="-1"');
  expect(rendered.y(59, 0)).toBe(normal.y(71, 0));
  const head = (svg: string) =>
    svg.match(/data-music-symbol="whole"[^>]*transform="([^"]+)"/)?.[1];
  expect(head(rendered.svg)).toBeDefined();
  expect(head(rendered.svg)).toBe(head(normal.svg));
  const restored = parseBackup(
    JSON.stringify({
      format: "ChoirStar backup",
      library: {
        version: 1,
        profiles: [],
        pieces: [tenor],
        settings: {},
        attempts: [],
      },
      recordings: {},
    }),
  ).library.pieces[0];
  expect(restored.parts[0].clefOctaveChange).toBe(-1);
  expect(restored.parts[0].notes[0].midi).toBe(59);
});
it("preserves the initial NWC bass clef through import and engraving", async () => {
  const piece = await importNwc(
    bytes(score(staff("|Note|Dur:Whole|Pos:0"))),
    "bass.nwctxt",
    parse,
  );
  expect(piece.parts[0].clef).toBe("bass");
  expect(piece.parts[0].notes[0].midi).toBe(50);
  expect(piece.importWarnings).not.toContain(
    "Clef changes are displayed using the initial clef.",
  );
  const rendered = notationBar(piece, piece.parts[0], 0, 300);
  expect(rendered.clef).toContain('data-music-symbol="bass"');
  expect(rendered.clef).not.toContain('data-music-symbol="treble"');
});
it("imports NWCTXT locally, preserving transposition, clef octave shifts and lyrics", async () => {
  const text = score(
    staff(
      '|StaffInstrument|Trans:12\n|Lyric1|Text:"Hel-lo"\n|Note|Dur:Half|Pos:0\n|Note|Dur:Half|Pos:1',
    ),
  );
  const p = await importNwc(bytes(text), "study.nwctxt", parse);
  expect(p.source).toBe("nwc");
  expect(p.title).toBe("Test score");
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([62, 64]);
  expect(p.parts[0].lyrics?.map((l) => [l.text, l.syllabic])).toEqual([
    ["Hel", "begin"],
    ["lo", "end"],
  ]);
  const octave = await importNwc(
    bytes(
      score(
        staff("|Clef|Type:Bass|OctaveShift:Octave Down\n|Note|Dur:Whole|Pos:0"),
      ),
    ),
    "octave.nwc",
    parse,
  );
  expect(octave.parts[0].notes[0].midi).toBe(38);
  expect(
    parseBackup(
      JSON.stringify({
        format: "ChoirStar backup",
        library: {
          version: 1,
          profiles: [],
          pieces: [p],
          settings: {},
          attempts: [],
        },
        recordings: {},
      }),
    ).library.pieces[0].source,
  ).toBe("nwc");
});
it("imports compressed files and embedded NWC 2.75 text", async () => {
  const text = score(staff("|Note|Dur:Whole|Pos:0"));
  const binary = Buffer.concat([
    Buffer.from("[NoteWorthy ArtWare]\0\0\0[NoteWorthy Composer]\0"),
    Buffer.from([0x4b, 2]),
    Buffer.from(text),
  ]);
  const compressed = Buffer.concat([
    Buffer.from("[NWZ]\0"),
    deflateSync(binary),
  ]);
  const p = await importNwc(
    compressed.buffer.slice(
      compressed.byteOffset,
      compressed.byteOffset + compressed.byteLength,
    ) as ArrayBuffer,
    "compressed.nwc",
    parse,
  );
  expect(p.parts[0].notes[0].midi).toBe(50);
  await expect(
    importNwc(bytes("[NWZ]\0bad"), "bad.nwc", parse),
  ).rejects.toThrow("compressed");
});
it("retains rests, key accidentals, ties, tuplets, chords, tempo and simple repeats", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          "|Key|Signature:F#\n|Tempo|Tempo:60|Base:Quarter\n|Bar|Style:MasterRepeatOpen\n|Note|Dur:Half|Pos:#2^\n|Note|Dur:Half|Pos:2\n|Bar\n|Chord|Dur:Half|Pos:0,2\n|Rest|Dur:Half\n|Bar|Style:MasterRepeatClose|Repeat:2",
        ),
      ),
    ),
    "rhythm.nwc",
    parse,
  );
  expect(p.bars).toHaveLength(4);
  expect(p.parts[0].notes[0].length).toBe(3840);
  expect(p.parts[0].notes[0].midi).toBe(54);
  expect(p.tempos[0].bpm).toBe(60);
  const triplet = await importNwc(
    bytes(
      score(
        staff(
          "|Note|Dur:4th,Triplet|Pos:0\n|Note|Dur:4th,Triplet|Pos:1\n|Note|Dur:4th,Triplet|Pos:2",
        ),
      ),
    ),
    "triplet.nwc",
    parse,
  );
  expect(triplet.parts[0].notes.map((n) => n.length)).toEqual([640, 640, 640]);
});
it("supports twelve parts and quoted separators without executing text", async () => {
  const p = await importNwc(
    bytes(
      score(
        Array.from({ length: 12 }, (_, i) =>
          staff("|Note|Dur:Whole|Pos:0", `Voice ${i + 1}`),
        ).join("\n"),
        "A | B & <C>",
      ),
    ),
    "12.nwc",
    parse,
  );
  expect(p.parts).toHaveLength(12);
  expect(p.title).toBe("A | B & <C>");
});
it("rejects incomplete navigation and malformed text", async () => {
  for (const command of [
    "|Ending|Endings:1",
    "|Flow|Style:DaCapo",
    "|Note|Dur:Half|Pos:0|Dur2:4th|Pos2:2",
    "|Chord|Dur:Half|Pos:0|Dur2:4th",
  ]) {
    await expect(
      importNwc(bytes(score(staff(command))), "bad.nwc", parse),
    ).rejects.toThrow();
  }
  expect(() => readNwcText("not a score")).toThrow();
  expect(() =>
    nwcToMusicXml(
      readNwcText(score(staff("|Note|Dur:Whole|Pos:9999"))),
      "bad.nwc",
    ),
  ).toThrow("position");
});

function binaryStudy(
  version = 0x14b,
  count = 1,
  extra: number[][] = [],
  clef?: number,
  lyricVerses: string[][] = [],
) {
  const u16 = (n: number) => Buffer.from([n & 255, (n >> 8) & 255]);
  const str = (s = "") => Buffer.from(s + "\0");
  const zero = (n: number) => Buffer.alloc(n);
  const modern = version >= 0x200;
  const header = [
    Buffer.from("[NoteWorthy ArtWare]\0\0\0[NoteWorthy Composer]\0"),
    u16(version),
    zero(4),
    str("qa"),
    str(),
    zero(10),
    str("Binary study"),
    str(),
    ...(modern ? [str()] : []),
    str(),
    str(),
    str(),
    zero(9),
    u16(1),
    str("0 0 0 0"),
    zero(3),
    zero(33),
    ...(modern ? [str()] : []),
    u16(24),
    Buffer.from([1, 1]),
    ...Array.from({ length: 12 }, () =>
      Buffer.concat([str("Times"), Buffer.from([0, 12, 0, 0])]),
    ),
    zero(4),
    ...(modern ? [zero(1)] : []),
    u16(count),
  ];
  const note = Buffer.concat([
    u16(8),
    zero(1),
    Buffer.from([0, 0, 0, 0, 0, 0, 0, 5]),
  ]);
  const staffs = Array.from({ length: count }, (_, i) =>
    Buffer.concat([
      str(`Voice ${i + 1}`),
      ...(modern ? [str(), str()] : []),
      str(),
      ...(modern
        ? [zero(27), Buffer.from([5]), u16(0), u16(12), zero(5)]
        : [zero(22), Buffer.from([12]), zero(6)]),
      u16(0),
      u16(lyricVerses.length),
      ...(lyricVerses.length
        ? [
            zero(4),
            ...lyricVerses.map((slots) => {
              const data = Buffer.concat([u16(0), ...slots.map(str), str()]);
              return Buffer.concat([u16(data.length), u16(0), data]);
            }),
            u16(0),
          ]
        : []),
      u16(0),
      u16(3 + extra.length + (clef === undefined ? 0 : 1)),
      ...(clef === undefined
        ? []
        : [Buffer.concat([u16(0), zero(1), u16(clef), u16(0)])]),
      note,
      ...extra.map((event) => Buffer.from(event)),
    ]),
  );
  const buffer = Buffer.concat([...header, ...staffs]);
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.length,
  ) as ArrayBuffer;
}
it("preserves blank binary lyric slots so later verses start in the third bar", async () => {
  const note = [8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5];
  const bar = [2, 0, 0, 0, 0];
  for (const version of [0x14b, 0x200, 0x201]) {
    const data = binaryStudy(
      version,
      1,
      [bar, note, bar, note, bar, note],
      undefined,
      [
        ["Hum", " hum", " Win", "-ter"],
        [" ", "  ", "\rSing", "-ing"],
        [" ", "  ", " Soft", "-ly"],
      ],
    );
    const commands = readNwcBinary(new Uint8Array(data));
    expect(commands.find((c) => c.name === "Lyric2")?.lyricSyllables).toEqual([
      " ",
      "  ",
      "\rSing",
      "-ing",
    ]);
    const piece = await importNwc(data, "verse-study.nwc", parse);
    const lyrics = piece.parts[0].lyrics!;
    for (const verse of ["2", "3"]) {
      const events = lyrics.filter((lyric) => lyric.verse === verse);
      expect(events).toHaveLength(2);
      expect(events.map((lyric) => lyric.tick)).toEqual([
        piece.bars[2].start,
        piece.bars[3].start,
      ]);
      expect(events.map((lyric) => lyric.syllabic)).toEqual(["begin", "end"]);
    }
    expect(lyrics.filter((l) => l.verse === "1").map((l) => l.tick)).toEqual(
      piece.bars.map((bar) => bar.start),
    );
  }
});
it("preserves binary NWC bass clefs for every supported binary version", async () => {
  for (const version of [0x14b, 0x200, 0x201]) {
    const piece = await importNwc(
      binaryStudy(version, 1, [], 1),
      "bass.nwc",
      parse,
    );
    expect(piece.parts[0].clef).toBe("bass");
    expect(piece.parts[0].notes[0].midi).toBe(62);
    expect(piece.importWarnings).not.toContain(
      "Clef changes are displayed using the initial clef.",
    );
  }
});
it("keeps the default treble clef when no clef precedes the music", async () => {
  const piece = await importNwc(
    bytes(
      score(
        '|AddStaff|Name:"Voice"\n|Note|Dur:Whole|Pos:0\n|Bar\n|Clef|Type:Bass\n|Note|Dur:Whole|Pos:0',
      ),
    ),
    "change.nwctxt",
    parse,
  );
  expect(piece.parts[0].clef).toBe("treble");
  expect(piece.parts[0].notes.map((note) => note.midi)).toEqual([71, 50]);
  expect(piece.importWarnings).toContain(
    "Clef changes are displayed using the initial clef.",
  );
});
it("imports bounded binary 1.75, 2.0 and 2.01 scores with twelve staves", async () => {
  for (const version of [0x14b, 0x200, 0x201]) {
    const piece = await importNwc(
      binaryStudy(version, 12),
      "binary.nwc",
      parse,
    );
    expect(piece.parts).toHaveLength(12);
    expect(piece.parts[0].notes[0].midi).toBe(83);
  }
  await expect(
    importNwc(binaryStudy().slice(0, 100), "truncated.nwc", parse),
  ).rejects.toThrow("Truncated");
});
it("rejects decompression overflow without allocating an unbounded output", async () => {
  const compressed = Buffer.concat([
    Buffer.from("[NWZ]\0"),
    deflateSync(Buffer.alloc(20 * 1024 * 1024 + 1, 65)),
  ]);
  await expect(
    importNwc(
      compressed.buffer.slice(
        compressed.byteOffset,
        compressed.byteOffset + compressed.length,
      ) as ArrayBuffer,
      "large.nwc",
      parse,
    ),
  ).rejects.toThrow("20 MB");
});

it("preserves tied accidentals across a bar boundary", async () => {
  const piece = await importNwc(
    bytes(score(staff("|Note|Dur:Whole|Pos:#2^\n|Bar\n|Note|Dur:Whole|Pos:2"))),
    "tie.nwc",
    parse,
  );
  expect(piece.parts[0].notes).toHaveLength(1);
  expect(piece.parts[0].notes[0].midi).toBe(54);
  expect(piece.parts[0].notes[0].length).toBe(7680);
});

it("unfolds NWC alternate endings through the shared MusicXML timeline", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          [
            "|Bar|Style:MasterRepeatOpen",
            "|Note|Dur:Whole|Pos:0",
            "|Bar",
            "|Ending|Endings:1",
            "|Note|Dur:Whole|Pos:1",
            "|Bar|Style:MasterRepeatClose",
            "|Ending|Endings:2",
            "|Note|Dur:Whole|Pos:2",
          ].join("\n"),
        ),
      ),
    ),
    "endings.nwctxt",
    parse,
  );
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([50, 52, 50, 53]);
});
it("closes a final NWC ending that runs to the closing barline", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          [
            "|Bar|Style:MasterRepeatOpen",
            "|Note|Dur:Whole|Pos:0",
            "|Bar",
            "|Ending|Endings:1",
            "|Note|Dur:Whole|Pos:1",
            "|Bar|Style:MasterRepeatClose",
            "|Ending|Endings:2",
            "|Note|Dur:Whole|Pos:2",
            "|Bar",
            "|Note|Dur:Whole|Pos:3",
            "|Bar",
          ].join("\n"),
        ),
      ),
    ),
    "final-ending.nwctxt",
    parse,
  );
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([50, 52, 50, 53, 55]);
});
it("unfolds NWC D.S. al Coda and D.C. al Fine", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          [
            "|Note|Dur:Whole|Pos:0",
            "|Bar",
            "|Flow|Style:Segno",
            "|Note|Dur:Whole|Pos:1",
            "|Bar",
            "|Note|Dur:Whole|Pos:2",
            "|Flow|Style:ToCoda",
            "|Bar",
            "|Note|Dur:Whole|Pos:3",
            "|Flow|Style:DSalCoda",
            "|Bar",
            "|Note|Dur:Whole|Pos:4",
            "|Bar",
            "|Flow|Style:Coda",
            "|Note|Dur:Whole|Pos:5",
          ].join("\n"),
        ),
      ),
    ),
    "coda.nwc",
    parse,
  );
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([
    50, 52, 53, 55, 52, 53, 59,
  ]);
  const fine = await importNwc(
    bytes(
      score(
        staff(
          "|Note|Dur:Whole|Pos:0\n|Flow|Style:Fine\n|Bar\n|Note|Dur:Whole|Pos:1\n|Flow|Style:DCalFine",
        ),
      ),
    ),
    "fine.nwc",
    parse,
  );
  expect(fine.parts[0].notes.map((n) => n.midi)).toEqual([50, 52, 50]);
});
it("uses the NWC default ending after a D.C. return", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          [
            "|Bar|Style:MasterRepeatOpen",
            "|Note|Dur:Whole|Pos:0",
            "|Bar",
            "|Ending|Endings:1",
            "|Note|Dur:Whole|Pos:1",
            "|Bar|Style:MasterRepeatClose",
            "|Ending|Endings:2",
            "|Note|Dur:Whole|Pos:2",
            "|Bar|Style:SectionClose",
            "|Ending|Endings:D",
            "|Note|Dur:Whole|Pos:3",
            "|Flow|Style:Fine",
            "|Bar|Style:SectionClose",
            "|Note|Dur:Whole|Pos:4",
            "|Flow|Style:DCalFine",
          ].join("\n"),
        ),
      ),
    ),
    "default.nwc",
    parse,
  );
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([
    50, 52, 50, 53, 57, 50, 55,
  ]);
});

it("decodes binary ending bitmasks and flow styles without losing byte alignment", () => {
  const events = [
    [3, 0, 0, 5, 0],
    [12, 0, 0, 0, 0, 8, 0],
    [3, 0, 0, 128, 0],
  ];
  for (const version of [0x14b, 0x200, 0x201]) {
    const commands = readNwcBinary(
      new Uint8Array(binaryStudy(version, 1, events)),
    );
    expect(commands.filter((c) => ["Ending", "Flow"].includes(c.name))).toEqual(
      [
        { name: "Ending", fields: { Endings: "1,3" } },
        { name: "Flow", fields: { Style: "DSalCoda" } },
        { name: "Ending", fields: { Endings: "D" } },
      ],
    );
  }
});

it("keeps a slurred syllable across a bar and repeats the following lyric at the correct note", async () => {
  const note = (slur = 0) => [8, 0, 0, 0, 0, 0, 0, 0, slur, 0, 5];
  const bar = [2, 0, 0, 0, 0];
  for (const version of [0x14b, 0x200, 0x201]) {
    const data = binaryStudy(
      version,
      1,
      [
        bar,
        [2, 0, 0, 6, 0],
        note(1),
        bar,
        note(2),
        bar,
        note(),
        [2, 0, 0, 7, 2],
      ],
      undefined,
      [["Intro", " Sing", " Next"]],
    );
    const p = await importNwc(data, "slur-study.nwc", parse);
    const lyrics = p.parts[0].lyrics!;
    expect(p.bars).toHaveLength(7);
    expect(lyrics.filter((l) => l.text).map((l) => [l.text, l.tick])).toEqual([
      ["Intro", p.bars[0].start],
      ["Sing", p.bars[1].start],
      ["Next", p.bars[3].start],
      ["Sing", p.bars[4].start],
      ["Next", p.bars[6].start],
    ]);
    expect(lyrics.find((l) => l.tick === p.bars[1].start)?.extend).toBe(
      "start",
    );
    expect(lyrics.find((l) => l.tick === p.bars[2].start)).toMatchObject({
      text: "",
      extend: "stop",
    });
  }
});
it("treats consecutive binary slur starts as one melisma", async () => {
  // Some files mark every slurred note "start" (slurred to the next note)
  // instead of start, continue and stop.
  const note = (slur = 0) => [8, 0, 0, 0, 0, 0, 0, 0, slur, 0, 5];
  for (const version of [0x14b, 0x200, 0x201]) {
    const data = binaryStudy(
      version,
      1,
      [note(1), note(1), note(), note()],
      undefined,
      [["Zero", " One", " Two"]],
    );
    const p = await importNwc(data, "slur-chain.nwc", parse);
    const ticks = p.parts[0].notes.map((n) => n.tick);
    expect(
      p.parts[0].lyrics!.filter((l) => l.text).map((l) => [l.text, l.tick]),
    ).toEqual([
      ["Zero", ticks[0]],
      ["One", ticks[1]],
      ["Two", ticks[4]],
    ]);
  }
});
it("honors explicit binary lyric Always/Never overrides", async () => {
  const never = [8, 0, 0, 0, 0, 0, 1, 0, 0, 0, 5];
  const alwaysEnd = [8, 0, 0, 0, 0, 128, 0, 0, 2, 0, 5];
  const normal = [8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5];
  for (const version of [0x14b, 0x200, 0x201]) {
    const data = binaryStudy(
      version,
      1,
      [never, alwaysEnd, normal],
      undefined,
      [["First", " Second", " Third"]],
    );
    const commands = readNwcBinary(new Uint8Array(data)).filter(
      (c) => c.name === "Note",
    );
    expect(commands[1].fields.Opts).toBe("Lyric=Never");
    expect(commands[2].fields.Opts).toBe("Lyric=Always");
    const p = await importNwc(data, "overrides.nwc", parse);
    expect(p.parts[0].lyrics!.filter((l) => l.text).map((l) => l.tick)).toEqual(
      [0, 7680, 11520],
    );
  }
});
it("uses NWCTXT slur continuation without consuming another lyric token", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          '|Lyric1|Text:"Sing next"\n|Note|Dur:Whole,Slur|Pos:0\n|Bar\n|Note|Dur:Whole|Pos:1\n|Bar\n|Note|Dur:Whole|Pos:2',
        ),
      ),
    ),
    "text-slur.nwctxt",
    parse,
  );
  expect(
    p.parts[0].lyrics!.filter((l) => l.text).map((l) => [l.text, l.tick]),
  ).toEqual([
    ["Sing", 0],
    ["next", 7680],
  ]);
});

it("retains triplet ratios, verse visits and their engraving through backup restore", async () => {
  const commands =
    "|Bar|Style:LocalRepeatOpen\n" +
    [0, 1, 2].map((i) => `|Note|Dur:8th,Triplet|Pos:${i}`).join("\n") +
    "\n|Note|Dur:Half|Pos:0\n|Bar|Style:LocalRepeatClose|Repeat:3";
  const piece = await importNwc(
    bytes(score(staff(commands).replace("Signature:4/4", "Signature:3/4"))),
    "triplets.nwctxt",
    parse,
  );
  expect(piece.parts[0].notes[0]).toMatchObject({
    tupletActual: 3,
    tupletNormal: 2,
    length: 320,
  });
  expect(piece.bars.map((b) => b.lyricPass)).toEqual([1, 2, 3]);
  const restored = parseBackup(
    JSON.stringify({
      format: "ChoirStar backup",
      library: {
        version: 1,
        profiles: [],
        pieces: [piece],
        settings: {},
        attempts: [],
      },
      recordings: {},
    }),
  ).library.pieces[0];
  expect(restored.bars).toEqual(piece.bars);
  expect(restored.parts[0].notes).toEqual(piece.parts[0].notes);
  for (let i = 0; i < 3; i++)
    expect(notationBar(restored, restored.parts[0], i, 300).svg).not.toContain(
      'data-event-kind="rest"',
    );
});

it("recognizes NWCTXT triplet boundary markers and preserves the first two notes' slur", async () => {
  const piece = await importNwc(
    bytes(
      score(
        staff(
          [
            "|Note|Dur:Half|Pos:0",
            "|Note|Dur:8th,Triplet=First,Slur|Pos:1",
            "|Note|Dur:8th,Triplet|Pos:#2",
            "|Note|Dur:8th,Triplet=End|Pos:0",
            "|Bar",
            "|Note|Dur:Half,Dotted|Pos:0",
          ].join("\n"),
        ).replace("Signature:4/4", "Signature:3/4"),
      ),
    ),
    "triplet-boundaries.nwctxt",
    parse,
  );
  expect(piece.bars.map((b) => b.end - b.start)).toEqual([2880, 2880]);
  expect(
    piece.parts[0].notes
      .slice(1, 4)
      .map((n) => [n.tick, n.length, n.tupletActual]),
  ).toEqual([
    [1920, 320, 3],
    [2240, 320, 3],
    [2560, 320, 3],
  ]);
  expect(piece.parts[0].notes[1].slurStart).toBe(true);
  expect(piece.parts[0].notes[2].slurStop).toBe(true);
  const svg = notationBar(piece, piece.parts[0], 0, 300).svg;
  expect(svg.match(/data-score-hitbox/g)).toHaveLength(1);
  expect(svg).not.toContain('data-event-kind="rest"');
  expect(svg).toContain('data-score-slur="true"');
  expect(svg.match(/data-score-tuplet=/g)).toHaveLength(1);
});

// The following cases reproduce, with synthetic notes, patterns found in
// real choir NWC files that previously failed or imported with wrong timing.
const notes = (part: {
  notes: { midi: number; tick: number; length: number }[];
}) => part.notes.map((n) => [n.midi, n.tick / 960, n.length / 960]);

it("reads binary chords in every version, including a second voice duration", async () => {
  // Chord header: the 8 note fields and a 16-bit member count.
  const member = (duration: number, pitch: number) => [
    8,
    0,
    0,
    duration,
    0,
    0,
    0,
    0,
    0,
    pitch,
    5,
  ];
  const chord = [10, 0, 0, 2, 0, 0, 0, 0, 0, 0, 5, 3, 0];
  for (const version of [0x14b, 0x200, 0x201]) {
    // Chord members are nested and not counted as staff objects.
    const data = binaryStudy(version, 1, [
      [2, 0, 0, 0, 0],
      [...chord, ...member(2, 0), ...member(2, -2), ...member(1, 2)],
      member(2, 0),
      member(2, 0),
    ]);
    const chordCommand = readNwcBinary(new Uint8Array(data)).find(
      (c) => c.name === "Chord",
    );
    expect(chordCommand?.fields).toMatchObject({
      Dur: "4th",
      Pos: "0,2",
      Dur2: "Half",
      Pos2: "-2",
    });
    const p = await importNwc(data, "chord.nwc", parse);
    // The study staff sounds an octave up. The quarter-note voice decides
    // when the next notes start.
    expect(notes(p.parts[0]).slice(1)).toEqual([
      [83, 4, 1],
      [86, 4, 1],
      [79, 4, 2],
      [83, 5, 1],
      [83, 6, 1],
    ]);
  }
});

it("plays NWCTXT second chord voices without moving later notes", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          "|Chord|Dur:Half|Pos:0|Dur2:Whole|Pos2:-4\n|Note|Dur:Half|Pos:1\n|Bar\n" +
            "|Note|Dur:Half|Pos:0\n|Chord|Dur:4th|Pos:0|Dur2:Whole|Pos2:2\n|Note|Dur:4th|Pos:0",
        ),
      ),
    ),
    "voices.nwctxt",
    parse,
  );
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 2],
    [43, 0, 4],
    [52, 2, 2],
    [50, 4, 2],
    [50, 6, 1],
    // A long second voice never sounds past its barline.
    [53, 6, 2],
    [50, 7, 1],
  ]);
});

it("repeats binary master repeats regardless of the local repeat count byte", async () => {
  const note = [8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5];
  for (const version of [0x14b, 0x200, 0x201]) {
    const data = binaryStudy(version, 1, [
      [2, 0, 0, 0, 0],
      [2, 0, 0, 6, 1],
      note,
      [2, 0, 0, 7, 1],
      note,
    ]);
    const p = await importNwc(data, "master-repeat.nwc", parse);
    expect(p.bars).toHaveLength(4);
    const local = readNwcBinary(
      new Uint8Array(binaryStudy(version, 1, [[2, 0, 0, 5, 3]])),
    ).find((c) => c.name === "Bar");
    expect(local?.fields).toEqual({ Style: "LocalRepeatClose", Repeat: "3" });
  }
});

it("plays a lone whole rest as a full bar and never pads incomplete bars", async () => {
  const p = await importNwc(
    bytes(
      score(
        '|AddStaff|Name:"Alto"\n|Clef|Type:Treble\n|TimeSig|Signature:3/4\n' +
          "|Note|Dur:4th|Pos:0\n|Bar\n|Rest|Dur:Whole\n|Bar\n|Note|Dur:Half|Pos:0\n|Bar\n" +
          "|Note|Dur:Half,Dotted|Pos:1\n|Bar\n|Note|Dur:4th|Pos:0\n|Rest|Dur:Whole",
      ),
    ),
    "rests.nwctxt",
    parse,
  );
  expect(p.bars.map((b) => (b.end - b.start) / 960)).toEqual([1, 3, 2, 3, 5]);
  expect(notes(p.parts[0])).toEqual([
    [71, 0, 1],
    [71, 4, 2],
    [72, 6, 3],
    [71, 9, 1],
  ]);
});

it("applies NWC accidentals to every octave of the note name until the barline", async () => {
  const p = await importNwc(
    bytes(
      score(
        '|AddStaff|Name:"Alto"\n|Clef|Type:Treble\n' +
          "|Note|Dur:4th|Pos:b-7\n|Note|Dur:4th|Pos:0\n|Note|Dur:4th|Pos:n7\n|Note|Dur:4th|Pos:0\n|Bar\n|Note|Dur:Whole|Pos:0",
      ),
    ),
    "accidentals.nwctxt",
    parse,
  );
  expect(p.parts[0].notes.map((n) => n.midi)).toEqual([58, 70, 83, 71, 71]);
});

it("accepts NWCTXT tempo, notehead and colour variants", async () => {
  const p = await importNwc(
    bytes(
      score(
        staff(
          "|Tempo|Base:Quarter Dotted|Tempo:60\n|Note|Dur:4th|Pos:-3x\n|Note|Dur:4th|Pos:0Y^!2\n|Note|Dur:Half|Pos:0",
        ),
      ),
    ),
    "variants.nwctxt",
    parse,
  );
  expect(p.tempos[0].bpm).toBe(90);
  expect(notes(p.parts[0])).toEqual([
    [45, 0, 1],
    [50, 1, 3],
  ]);
  expect(p.importWarnings?.join(" ")).toContain("noteheads");
});

it("ignores mid-staff instrument changes unless they transpose", async () => {
  const change = (trans: number) =>
    bytes(
      score(
        staff(
          `|Note|Dur:Half|Pos:0\n|Instrument|Name:"Woodblock"|Patch:115|Trans:${trans}\n|Note|Dur:Half|Pos:0`,
        ),
      ),
    );
  const p = await importNwc(change(0), "instrument.nwctxt", parse);
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 2],
    [50, 2, 2],
  ]);
  expect(p.importWarnings?.join(" ")).toContain("instrument changes");
  await expect(
    importNwc(change(-12), "transpose.nwctxt", parse),
  ).rejects.toThrow("transposition");
});

it("aligns a staff with a missing barline and uses the most common meter", async () => {
  const voice = (name: string, meter: string, bars: string) =>
    `|AddStaff|Name:"${name}"\n|Clef|Type:Treble\n|TimeSig|Signature:${meter}\n${bars}`;
  const full = "|Note|Dur:Half|Pos:0\n|Note|Dur:Half|Pos:1\n";
  const p = await importNwc(
    bytes(
      score(
        [
          voice("S", "4/4", `${full}|Bar\n${full}|Bar\n${full}`),
          // The author forgot one barline and wrote the wrong meter.
          voice("A", "3/4", `${full}${full}|Bar\n${full}`),
          voice("T", "4/4", `${full}|Bar\n${full}|Bar\n${full}`),
        ].join("\n"),
      ),
    ),
    "barlines.nwctxt",
    parse,
  );
  expect(p.bars).toHaveLength(3);
  expect(p.bars.map((b) => b.meter)).toEqual([
    [4, 4],
    [4, 4],
    [4, 4],
  ]);
  expect(notes(p.parts[1])).toEqual(notes(p.parts[0]));
  expect(p.importWarnings?.join(" ")).toContain("missing or extra barlines");
  expect(p.importWarnings?.join(" ")).toContain("most common");
});

// Synthetic reproductions of patterns found in a 451-file member-area
// collection that previously failed to import.
const nwctxt = (text: string, name = "study.nwctxt") =>
  importNwc(bytes(score(text)), name, parse);

it("plays a rest chord's second voice while the rest decides the next onset", async () => {
  const p = await nwctxt(
    staff(
      "|Note|Dur:4th|Pos:0\n|RestChord|Dur:4th|Opts:Stem=Up|Dur2:Half|Pos2:2\n|Note|Dur:Half|Pos:0",
    ),
  );
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 1],
    [53, 1, 2],
    [50, 2, 2],
  ]);
});

it("reads binary rest chords with note or nested chord members", async () => {
  const member = (duration: number, pitch: number) => [
    8,
    0,
    0,
    duration,
    0,
    0,
    0,
    0,
    0,
    pitch,
    5,
  ];
  const rest = (count: number) => [18, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, count, 0];
  const chord = [10, 0, 0, 1, 0, 0, 0, 0, 0, 0, 5, 2, 0];
  for (const version of [0x14b, 0x200]) {
    const data = binaryStudy(version, 1, [
      [2, 0, 0, 0, 0],
      [...rest(1), ...member(1, 0)],
      [...rest(1), ...chord, ...member(1, 0), ...member(1, 2)],
      member(2, 0),
      member(2, 0),
    ]);
    const restChords = readNwcBinary(new Uint8Array(data)).filter(
      (c) => c.name === "RestChord",
    );
    expect(restChords.map((c) => c.fields)).toEqual([
      { Dur: "4th", Dur2: "Half", Pos2: "0" },
      { Dur: "4th", Dur2: "Half", Pos2: "0,-2" },
    ]);
    const p = await importNwc(data, "rest-chord.nwc", parse);
    expect(notes(p.parts[0]).slice(1)).toEqual([
      [83, 4, 2],
      [83, 5, 2],
      [79, 5, 2],
      [83, 6, 1],
      [83, 7, 1],
    ]);
  }
});

it("skips note-less tempo tracks and percussion staves", async () => {
  const p = await nwctxt(
    [
      staff("|Note|Dur:Whole|Pos:0\n|Bar\n|Note|Dur:Whole|Pos:0"),
      staff("|Rest|Dur:Whole", "Tempo Track"),
      '|AddStaff|Name:"Body"\n|Clef|Type:Percussion\n|Note|Dur:Whole|Pos:0',
    ].join("\n"),
  );
  expect(p.parts.map((part) => part.name)).toEqual(["Bass"]);
  expect(p.importWarnings).toEqual(
    expect.arrayContaining([
      "NWC percussion staves are skipped.",
      "NWC staves without notes (such as a tempo track) are skipped, including any tempo changes they hold.",
    ]),
  );
});

it("completes a staff that ends early with rests that keep the repeats", async () => {
  const p = await nwctxt(
    [
      staff(
        "|Note|Dur:Whole|Pos:0\n|Bar|Style:MasterRepeatOpen\n|Note|Dur:Whole|Pos:1\n|Bar|Style:MasterRepeatClose",
        "Tenor",
      ),
      staff("|Note|Dur:Whole|Pos:0"),
    ].join("\n"),
  );
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 4],
    [52, 4, 4],
    [52, 8, 4],
  ]);
  expect(notes(p.parts[1])).toEqual([[50, 0, 4]]);
  expect(p.importWarnings).toContain(
    "Some NWC staves end before the others; they were completed with rests.",
  );
});

it("carries out a Fine or jump drawn inside a bar at its barline", async () => {
  const p = await nwctxt(
    staff(
      "|Note|Dur:Whole|Pos:0\n|Bar\n|Note|Dur:Half|Pos:1\n|Flow|Style:Fine\n|Rest|Dur:Half\n|Bar\n" +
        "|Note|Dur:Half|Pos:2\n|Flow|Style:DCalFine\n|Rest|Dur:Half",
    ),
  );
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 4],
    [52, 4, 2],
    [53, 8, 2],
    [50, 12, 4],
    [52, 16, 2],
  ]);
});

it("accepts C keys, plug-in objects and lone endings", async () => {
  const p = await nwctxt(
    staff(
      "|Key|Signature:C|Tonic:C\n|User|BarLabel.ms|Pos:10|Text:A\n|Note|Dur:Whole|Pos:0\n|Bar\n" +
        "|Ending|Endings:1\n|Note|Dur:Whole|Pos:1\n|Bar|Style:SectionClose",
    ),
  );
  expect(notes(p.parts[0])).toEqual([
    [50, 0, 4],
    [52, 4, 4],
  ]);
  expect(p.importWarnings).toContain(
    "NWC repeat endings without a repeat are ignored; the bars play once.",
  );
});

it("plays a local repeat with more than sixteen passes", async () => {
  const p = await nwctxt(
    staff(
      "|Bar|Style:LocalRepeatOpen\n|Note|Dur:Whole|Pos:2\n|Bar|Style:LocalRepeatClose|Repeat:30",
    ),
  );
  expect(p.parts[0].notes).toHaveLength(30);
});

// Found by comparing the member-area files with the website's MIDI exports.
it("keeps pitch through binary instrument changes", async () => {
  const note = [8, 0, 0, 2, 0, 0, 0, 0, 0, 0, 5];
  for (const version of [0x14b, 0x200]) {
    const instrument = [
      4,
      0,
      0,
      0xf8,
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      ...(version >= 0x200
        ? [...Buffer.from("[#001]\0"), 0, 10, 30, 45, 60, 75, 92, 108, 127]
        : []),
    ];
    const p = await importNwc(
      binaryStudy(version, 1, [[2, 0, 0, 0, 0], instrument, note]),
      "instrument.nwc",
      parse,
    );
    expect(notes(p.parts[0]).slice(1)).toEqual([[83, 4, 1]]);
  }
});

it("ends a second ending where the next master repeat begins", async () => {
  const p = await nwctxt(
    staff(
      "|Bar|Style:MasterRepeatOpen\n|Note|Dur:Whole|Pos:0\n|Bar\n|Ending|Endings:1\n|Note|Dur:Whole|Pos:1\n" +
        "|Bar|Style:MasterRepeatClose\n|Ending|Endings:2\n|Note|Dur:Whole|Pos:2\n" +
        "|Bar|Style:MasterRepeatOpen\n|Note|Dur:Whole|Pos:3\n|Bar|Style:MasterRepeatClose",
    ),
  );
  expect(notes(p.parts[0]).map(([midi, start]) => [midi, start])).toEqual([
    [50, 0],
    [52, 4],
    [50, 8],
    [53, 12],
    [55, 16],
    [55, 20],
  ]);
});

it("gives no time to binary rests flagged like grace notes", async () => {
  const graceRest = [9, 0, 0, 1, 0, 0x40, 0, 4, 0x20, 0, 0];
  const p = await importNwc(
    binaryStudy(0x200, 1, [
      [2, 0, 0, 0, 0],
      graceRest,
      [8, 0, 0, 2, 0, 0, 0, 0, 0, 0, 5],
    ]),
    "grace-rest.nwc",
    parse,
  );
  expect(notes(p.parts[0]).slice(1)).toEqual([[83, 4, 1]]);
});
it("drops stray control characters that XML cannot contain", async () => {
  const note = [8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5];
  const invalid = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
  // Binary lyric slots, as in a real file with a stray U+001F.
  const data = binaryStudy(0x200, 1, [note, note], undefined, [
    ["One", " \u001f_", " Three"],
  ]);
  const commands = readNwcBinary(new Uint8Array(data));
  expect(nwcToMusicXml(commands, "binary.nwc").text).not.toMatch(invalid);
  const p = await importNwc(data, "binary.nwc", parse);
  const ticks = p.parts[0].notes.map((n) => n.tick);
  expect(
    p.parts[0]
      .lyrics!.filter((l) => l.text.trim())
      .map((l) => [l.text, l.tick]),
  ).toEqual([
    ["One", ticks[0]],
    ["Three", ticks[2]],
  ]);
  // NWCTXT lyric and title text.
  const text = nwcToMusicXml(
    readNwcText(
      score(
        staff(
          '|Lyric1|Text:"Sing \u001fnow"\n|Note|Dur:Half|Pos:0\n|Note|Dur:Half|Pos:1',
        ),
        "Song\u0007",
      ),
    ),
    "text.nwctxt",
  ).text;
  expect(text).not.toMatch(invalid);
  expect(text).toContain("<text>now</text>");
});
