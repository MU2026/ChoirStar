import { importMusicXml } from "./musicxml";
import { nwcDecode, readNwcBinary, type NwcCommand } from "./nwc-binary";
import type { Piece } from "./model";
const LIMIT = 20 * 1024 * 1024;
// XML 1.0 forbids most control characters; NWC text can contain stray ones.
// eslint-disable-next-line no-control-regex
const invalidXml = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const xml = (text: string) =>
  text
    .replace(invalidXml, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const integer = (value: string, label: string, min: number, max: number) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`Invalid NWC ${label}.`);
  return n;
};
export function readNwcText(text: string): NwcCommand[] {
  if (
    !/^!NoteWorthyComposer\([\d.]+\)/.test(text.trimStart()) ||
    !text.includes("!NoteWorthyComposer-End")
  )
    throw new Error("Invalid or incomplete NWCTXT score.");
  const commands: NwcCommand[] = [];
  for (const line of text
    .slice(0, text.indexOf("!NoteWorthyComposer-End"))
    .split(/\r?\n/)) {
    if (!line.startsWith("|")) continue;
    const fields: string[] = [];
    let field = "",
      quoted = false,
      escaped = false;
    for (const char of line.slice(1)) {
      if (escaped) {
        field += char === "n" ? "\n" : char === "r" ? "\r" : char;
        escaped = false;
      } else if (char === "\\" && quoted) escaped = true;
      else if (char === '"') quoted = !quoted;
      else if (char === "|" && !quoted) {
        fields.push(field);
        field = "";
      } else field += char;
    }
    if (quoted || escaped) throw new Error("Invalid NWCTXT quoted text.");
    fields.push(field);
    const name = fields.shift()!;
    const attributes: Record<string, string> = {};
    for (const part of fields) {
      const index = part.indexOf(":");
      if (index < 0) continue;
      const key = part.slice(0, index);
      if (Object.hasOwn(attributes, key))
        throw new Error(
          `NWC ${name} with multiple ${key} fields requires MusicXML export.`,
        );
      attributes[key] = part.slice(index + 1);
    }
    commands.push({ name, fields: attributes });
    // Large masses with many staves reach about 100,000 commands.
    if (commands.length > 250000)
      throw new Error("NWC contains too many notation objects.");
  }
  return commands;
}
export async function decodeNwc(data: ArrayBuffer): Promise<NwcCommand[]> {
  let bytes = new Uint8Array(data);
  if (bytes.length > LIMIT)
    throw new Error("NWC files must be smaller than 20 MB.");
  if (nwcDecode(bytes.subarray(0, 6)) === "[NWZ]\0") {
    const reader = new Blob([bytes.subarray(6)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > LIMIT) {
          await reader.cancel();
          throw new Error("Decompressed NWC exceeds the 20 MB limit.");
        }
        chunks.push(value);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("20 MB"))
        throw error;
      throw new Error("The compressed NWC file is invalid or incomplete.");
    }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
  }
  const textHeader = "!NoteWorthyComposer(";
  const decoded = nwcDecode(bytes);
  if (decoded.trimStart().startsWith(textHeader)) return readNwcText(decoded);
  const binaryHeader = "[NoteWorthy ArtWare]\0\0\0[NoteWorthy Composer]\0";
  if (
    decoded.startsWith(binaryHeader) &&
    bytes[45] === 0x4b &&
    bytes[46] === 2
  ) {
    const index = new TextDecoder("latin1").decode(bytes).indexOf(textHeader);
    if (index < 0)
      throw new Error("This NWC 2.75 file contains no embedded NWCTXT score.");
    return readNwcText(nwcDecode(bytes.subarray(index)).replace(/\0+$/, ""));
  }
  return readNwcBinary(bytes);
}

export function nwcToMusicXml(commands: NwcCommand[], filename: string) {
  const warnings = new Set<string>();
  const staves: { name: string; commands: NwcCommand[] }[] = [];
  let title = filename.replace(/\.(nwc|nwctxt)$/i, "");
  for (const command of commands) {
    if (command.name === "SongInfo") title = command.fields.Title || title;
    else if (command.name === "AddStaff")
      staves.push({
        name: command.fields.Name || `Part ${staves.length + 1}`,
        commands: [],
      });
    else if (staves.length) staves.at(-1)!.commands.push(command);
  }
  if (!staves.length || staves.length > 64)
    throw new Error("NWC must contain between 1 and 64 staves.");
  // Scores converted from MIDI often keep a "Tempo Track" staff of rests.
  // Percussion staves (such as body percussion) have no sung pitches.
  const percussion = staves.filter((staff) =>
    staff.commands.some(
      (c) => c.name === "Clef" && c.fields.Type === "Percussion",
    ),
  );
  if (percussion.length && percussion.length < staves.length) {
    staves.splice(
      0,
      staves.length,
      ...staves.filter((staff) => !percussion.includes(staff)),
    );
    warnings.add("NWC percussion staves are skipped.");
  }
  const sounding = (staff: (typeof staves)[number]) =>
    staff.commands.some((c) => /^(Note|Chord|RestChord)$/.test(c.name));
  if (staves.some(sounding) && !staves.every(sounding)) {
    staves.splice(0, staves.length, ...staves.filter(sounding));
    warnings.add(
      "NWC staves without notes (such as a tempo track) are skipped, including any tempo changes they hold.",
    );
  }
  // `barlines`, when given, holds the bar positions most staves agree on.
  const convert = (
    staff: (typeof staves)[number],
    i: number,
    barlines?: Set<number>,
  ) => {
    let center = 34,
      hasClef = false,
      clefShift = 0,
      transpose = 0,
      fifths = 0,
      beats = 4,
      beatType = 4;
    let pending = "",
      used = 0,
      elapsed = 0,
      measure = 0;
    const barTimes: number[] = [];
    const measures: string[] = [];
    const accidentals = new Map<number, number>();
    const ties = new Set<string>();
    const verses = new Map<string, { text: string; syllabic: string }[]>();
    let lyricIndex = 0;
    let inSlur = false;
    const DIV = 960;
    const attrs = (value: string) => {
      pending += `<attributes>${value}</attributes>`;
    };
    const setTranspose = () =>
      attrs(
        `<transpose><chromatic>${transpose + clefShift}</chromatic></transpose>`,
      );
    let ending = "";
    // NWC carries out jumps and Fine at the barline wherever they are drawn.
    let jumps = "";
    const closeEnding = () => {
      if (ending)
        pending += `<barline location="right"><ending number="${ending}" type="stop"/></barline>`;
      ending = "";
    };
    const bar = (right = "", left = "", inserted = false) => {
      if (used || right) {
        measures.push(
          // NWC never pads a bar: pickups and the bars that complete them
          // are exactly as long as their notes in every staff.
          `<measure number="${++measure}"${used < (DIV * beats * 4) / beatType ? ' implicit="yes"' : ""}>${pending}${jumps}${right}</measure>`,
        );
        pending = "";
        jumps = "";
        elapsed += used;
        barTimes.push(Math.round(elapsed));
        used = 0;
        // An inserted barline is not in this staff, so accidentals carry on.
        if (!inserted) accidentals.clear();
      }
      pending += left;
      if (measures.length > 20000)
        throw new Error("NWC contains too many measures.");
    };
    attrs(
      `<divisions>${DIV}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><key><fifths>0</fifths></key>`,
    );
    for (const [commandIndex, command] of staff.commands.entries()) {
      const f = command.fields,
        type = command.name;
      if (/^Lyric\d+$/.test(type)) {
        if (command.lyricSyllables) {
          // Binary NWC keeps explicit note slots and puts syllable-joining
          // hyphens before the following syllable. Do not tokenize as prose:
          // even a whitespace-only slot consumes a note in this verse.
          const slots = command.lyricSyllables.map((slot) =>
            slot.replace(invalidXml, "").trim(),
          );
          verses.set(
            type.slice(5),
            slots.map((slot, index) => {
              const text = slot.replace(/^-/, "").replace(/_/g, " ");
              const continues = slot.startsWith("-");
              const nextContinues =
                !!text && !!slots[index + 1]?.startsWith("-");
              return {
                text,
                syllabic: continues
                  ? nextContinues
                    ? "middle"
                    : "end"
                  : nextContinues
                    ? "begin"
                    : "single",
              };
            }),
          );
          continue;
        }
        const tokens =
          (f.Text || "")
            .replace(invalidXml, "")
            .replace(/\r?\n/g, " ")
            .match(/[^\s-]+-?/g) || [];
        let continuing = false;
        verses.set(
          type.slice(5),
          tokens.map((token) => {
            const hyphen = token.endsWith("-");
            const text = token.replace(/-$/, "").replace(/_/g, " ");
            const syllabic = continuing
              ? hyphen
                ? "middle"
                : "end"
              : hyphen
                ? "begin"
                : "single";
            continuing = hyphen;
            return { text, syllabic };
          }),
        );
      } else if (type === "Clef") {
        const clefs: Record<string, [number, string, number]> = {
          Treble: [34, "G", 2],
          Bass: [22, "F", 4],
          Alto: [28, "C", 3],
          Tenor: [26, "C", 4],
        };
        const clef = clefs[f.Type];
        if (!clef) throw new Error(`NWC clef ${f.Type} is not supported.`);
        center = clef[0];
        clefShift =
          f.OctaveShift === "Octave Up"
            ? 12
            : f.OctaveShift === "Octave Down"
              ? -12
              : 0;
        if (
          f.OctaveShift &&
          !["Octave Up", "Octave Down"].includes(f.OctaveShift)
        )
          throw new Error("Unsupported NWC clef octave shift.");
        attrs(
          `<clef><sign>${clef[1]}</sign><line>${clef[2]}</line>${clefShift ? `<clef-octave-change>${clefShift / 12}</clef-octave-change>` : ""}</clef>`,
        );
        hasClef = true;
        setTranspose();
      } else if (type === "StaffInstrument" || type === "Instrument") {
        // Binary instrument changes carry no transposition; keep the current.
        const trans =
          type === "Instrument" && f.Trans === undefined
            ? transpose
            : integer(f.Trans || "0", "transposition", -48, 48);
        if (used || measures.length) {
          // A mid-staff sound change only matters if it also transposes.
          if (trans !== transpose)
            throw new Error(
              "NWC transposition changes within a staff require MusicXML export.",
            );
          warnings.add(
            "NWC instrument changes within a staff are ignored; practice playback uses the track instrument.",
          );
          continue;
        }
        transpose = trans;
        setTranspose();
      } else if (type === "TimeSig") {
        const match = /^(\d+)\/(\d+)$/.exec(
          f.Signature === "Common"
            ? "4/4"
            : f.Signature === "AllaBreve"
              ? "2/2"
              : f.Signature || "",
        );
        if (!match) throw new Error("Unsupported NWC time signature.");
        beats = integer(match[1], "meter", 1, 64);
        beatType = integer(match[2], "meter", 1, 64);
        attrs(
          `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>`,
        );
      } else if (type === "Key") {
        if (f.Fifths !== undefined)
          fifths = integer(f.Fifths, "key signature", -7, 7);
        else {
          // "C" is how NWCTXT writes a key without sharps or flats.
          const keys = (f.Signature || "")
            .split(",")
            .filter((k) => k && k !== "C");
          const sign = keys.every((k) => k.endsWith("#")) ? 1 : -1;
          const standard =
            sign === 1
              ? ["F#", "C#", "G#", "D#", "A#", "E#", "B#"]
              : ["Bb", "Eb", "Ab", "Db", "Gb", "Cb", "Fb"];
          if (keys.some((k, i) => k !== standard[i]))
            throw new Error("Custom NWC key signatures are not supported.");
          fifths = keys.length * sign;
        }
        attrs(`<key><fifths>${fifths}</fifths></key>`);
        accidentals.clear();
      } else if (type === "Tempo") {
        // NWCTXT writes dotted units as "Quarter Dotted" or "Quarter,Dotted".
        const base = (f.Base || "Quarter").split(/[,\s]+/);
        const factors: Record<string, number> = {
          Half: 2,
          Quarter: 1,
          Eighth: 0.5,
        };
        if (!(base[0] in factors))
          throw new Error("Unsupported NWC tempo beat unit.");
        const tempo =
          integer(f.Tempo || "120", "tempo", 1, 1000) *
          factors[base[0]] *
          (base.includes("Dotted") ? 1.5 : 1);
        pending += `<direction><sound tempo="${tempo}"/></direction>`;
      } else if (type === "Bar") {
        const style = f.Style || "Single";
        const backward = /(?:Local|Master)(?:Repeat)?Close/.test(style),
          forward = /(?:Local|Master)(?:Repeat)?Open/.test(style);
        const times = integer(f.Repeat || "2", "repeat count", 0, 99) || 2;
        if (
          barlines &&
          used &&
          !backward &&
          !forward &&
          ["Single", "Double", "Hidden"].includes(style) &&
          !barlines.has(Math.round(elapsed + used))
        ) {
          // Other staves have no barline here; keep this staff's bar going.
          accidentals.clear();
          continue;
        }
        // An ending also stops where a new master repeat begins; local
        // repeats may sit inside an ending.
        if (
          backward ||
          style === "MasterRepeatOpen" ||
          style === "SectionClose"
        )
          closeEnding();
        bar(
          backward
            ? `<barline location="right"><repeat direction="backward" times="${times}"/></barline>`
            : "",
          forward
            ? '<barline location="left"><repeat direction="forward"/></barline>'
            : "",
        );
      } else if (type === "Ending") {
        // An ending with nothing to return to is only a printed bracket;
        // the single pass plays through it.
        if (
          !staff.commands.some(
            (c) =>
              (c.name === "Bar" && /RepeatClose/.test(c.fields.Style || "")) ||
              (c.name === "Flow" &&
                !["Segno", "Coda"].includes(c.fields.Style)),
          )
        ) {
          warnings.add(
            "NWC repeat endings without a repeat are ignored; the bars play once.",
          );
          continue;
        }
        if (!(f.Endings === "D" || /^[1-7](,[1-7])*$/.test(f.Endings || "")))
          throw new Error("Unsupported NWC ending numbers.");
        closeEnding();
        if (used) bar();
        ending = f.Endings === "D" ? "16" : f.Endings || "";
        pending += `<barline location="left"><ending number="${ending}"${ending === "16" ? ' choirstar-return-only="yes"' : ""} type="start"/></barline>`;
      } else if (type === "Flow") {
        const styles: Record<string, string> = {
          Segno: 'segno="segno"',
          Coda: 'coda="coda"',
          Fine: 'fine="yes"',
          ToCoda: 'tocoda="coda"',
          DaCapo: 'dacapo="yes"',
          DCalFine: 'dacapo="yes"',
          DCalCoda: 'dacapo="yes"',
          DalSegno: 'dalsegno="segno"',
          DSalFine: 'dalsegno="segno"',
          DSalCoda: 'dalsegno="segno"',
        };
        const sound = styles[f.Style];
        if (!sound)
          throw new Error(`Unsupported NWC flow instruction: ${f.Style}.`);
        // Start markers belong to the following measure; jump instructions end one.
        if (["Segno", "Coda"].includes(f.Style) && used) bar();
        if (["Segno", "Coda"].includes(f.Style))
          pending += `<direction><sound ${sound}/></direction>`;
        else jumps += `<direction><sound ${sound}/></direction>`;
      } else if (
        type === "Note" ||
        type === "Chord" ||
        type === "Rest" ||
        type === "RestChord"
      ) {
        // Use the default only when music starts without an explicit clef.
        if (!hasClef) {
          attrs("<clef><sign>G</sign><line>2</line></clef>");
          hasClef = true;
        }
        if (
          type === "RestChord"
            ? !f.Dur2
            : type !== "Chord" && (f.Dur2 || f.Pos2)
        )
          throw new Error("Invalid NWC second chord voice.");
        if (!f.Dur2 !== !f.Pos2)
          throw new Error("Invalid NWC second chord voice.");
        const values: Record<string, number> = {
          Whole: 4,
          Half: 2,
          "4th": 1,
          "8th": 0.5,
          "16th": 0.25,
          "32nd": 0.125,
          "64th": 0.0625,
        };
        const duration = (text: string) => {
          const parts = text.split(",");
          if (!(parts[0] in values))
            throw new Error("Unsupported NWC note duration.");
          const triplet = parts.some((value) =>
            /^Triplet(?:=(?:First|End))?$/.test(value),
          );
          return {
            parts,
            triplet,
            length:
              values[parts[0]] *
              DIV *
              (parts.includes("DblDotted")
                ? 1.75
                : parts.includes("Dotted")
                  ? 1.5
                  : 1) *
              (triplet ? 2 / 3 : 1),
          };
        };
        // NWCTXT Dur2/Pos2 is a second chord voice with its own duration.
        // In a RestChord the first voice is a rest and only Dur2 sounds.
        const voices = [
          {
            ...duration(f.Dur || ""),
            pos: type === "RestChord" ? null : f.Pos || "",
          },
          ...(f.Dur2 ? [{ ...duration(f.Dur2), pos: f.Pos2 }] : []),
        ];
        const dur = voices.flatMap((voice) => voice.parts);
        if (dur.includes("Grace")) {
          warnings.add("NWC grace notes are omitted.");
          continue;
        }
        if (barlines && used && barlines.has(Math.round(elapsed + used)))
          bar("", "", true);
        const nominal = (DIV * beats * 4) / beatType;
        // NWC plays a lone whole rest as a full-bar rest in any meter.
        const next = staff.commands
          .slice(commandIndex + 1)
          .find((c) => /^(Note|Chord|Rest|RestChord|Bar)$/.test(c.name));
        const barRest =
          type === "Rest" &&
          f.Dur === "Whole" &&
          !used &&
          (!next || next.name === "Bar");
        // Like NWC, the shorter voice decides when the next note starts.
        const length = barRest
          ? nominal
          : Math.min(...voices.map((voice) => voice.length));
        const members = (
          type === "Rest"
            ? [{ position: "", length, triplet: voices[0].triplet }]
            : voices.flatMap((voice) =>
                (voice.pos?.split(",") ?? []).map((position) => ({
                  position,
                  // Longer voice notes sound on, but not past the barline.
                  length: Math.min(
                    voice.length,
                    Math.max(length, nominal - used),
                  ),
                  triplet: voice.triplet,
                })),
              )
        ).sort((a, b) => a.length - b.length);
        if (!members.length || members.length > 64)
          throw new Error("Invalid NWC chord size.");
        let continuingTie = false;
        const alwaysLyric = (f.Opts || "").includes("Lyric=Always");
        const neverLyric = (f.Opts || "").includes("Lyric=Never");
        // Some files mark every slurred note "start" (slurred to the next
        // note), so a note after a slurred note is always inside the slur.
        const slurContinuation =
          inSlur || command.slur === "continue" || command.slur === "stop";
        const slurOut = command.slur
          ? command.slur === "start" || command.slur === "continue"
          : dur.includes("Slur");
        for (const [index, member] of members.entries()) {
          const position = member.position;
          if (type === "Rest") {
            pending += `<note><rest/><duration>${length}</duration></note>`;
            break;
          }
          // Accidental, staff position, optional notehead letter, tie, colour.
          const match = /^([#bnxv]?)(-?\d+)([A-Za-z]?)(\^)?(?:![0-7])?$/.exec(
            position,
          );
          if (!match) throw new Error("Unsupported NWC note position.");
          const pitch = center + integer(match[2], "staff position", -100, 100),
            stepIndex = ((pitch % 7) + 7) % 7;
          const step = "CDEFGAB"[stepIndex],
            octave = Math.floor(pitch / 7);
          const keys =
            fifths > 0
              ? "FCGDAEB".slice(0, fifths)
              : "BEADGCF".slice(0, -fifths);
          const explicit: Record<string, number> = {
            "#": 1,
            b: -1,
            n: 0,
            x: 2,
            v: -2,
          };
          const pendingAlter = [...ties]
            .find((identity) => identity.startsWith(`${pitch}:`))
            ?.split(":")[1];
          const alter = match[1]
            ? explicit[match[1]]
            : pendingAlter !== undefined
              ? Number(pendingAlter)
              : (accidentals.get(stepIndex) ??
                (keys.includes(step) ? Math.sign(fifths) : 0));
          // NWC applies an accidental to that note name in every octave
          // until the barline, unlike standard engraving practice.
          if (match[1]) accidentals.set(stepIndex, alter);
          if (match[3])
            warnings.add(
              "NWC special noteheads (such as x for spoken notes) are imported as ordinary pitched notes.",
            );
          const identity = `${pitch}:${alter}`;
          const stop = ties.has(identity);
          if (!index) continuingTie = stop;
          ties.delete(identity);
          if (match[4]) ties.add(identity);
          pending += `<note>${index ? "<chord/>" : ""}<pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch><duration>${member.length}</duration>${stop ? '<tie type="stop"/>' : ""}${match[4] ? '<tie type="start"/>' : ""}`;
          if (member.triplet)
            pending +=
              "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>";
          if (!index && (slurOut || slurContinuation))
            pending += `<notations>${slurContinuation && !slurOut ? '<slur type="stop"/>' : ""}${slurOut && !slurContinuation ? '<slur type="start"/>' : ""}</notations>`;
          const lyricAllowed =
            !index &&
            (!stop || alwaysLyric) &&
            (!slurContinuation || alwaysLyric) &&
            !neverLyric;
          if (lyricAllowed)
            for (const [verse, tokens] of verses) {
              const token = tokens[lyricIndex];
              if (token?.text)
                pending += `<lyric number="${xml(verse)}"><syllabic>${token.syllabic}</syllabic><text>${xml(token.text)}</text>${slurOut ? '<extend type="start"/>' : ""}</lyric>`;
            }
          if (!index && slurContinuation && !lyricAllowed)
            for (const [verse, tokens] of verses)
              if (tokens[lyricIndex - 1]?.text)
                pending += `<lyric number="${xml(verse)}"><extend type="${slurOut ? "continue" : "stop"}"/></lyric>`;
          pending += "</note>";
        }
        // A rest chord's notes may outlast its rest; the next note still
        // starts when the rest ends.
        if (type === "RestChord" && members[0].length > length)
          pending += `<backup><duration>${members[0].length - length}</duration></backup>`;
        if (
          type !== "Rest" &&
          (!continuingTie || alwaysLyric) &&
          (!slurContinuation || alwaysLyric) &&
          !neverLyric
        )
          lyricIndex++;
        inSlur = type !== "Rest" && slurOut;
        used += length;
      } else if (type === "TempoVariance")
        warnings.add(
          "NWC expressive tempo changes and fermatas use the written note timing.",
        );
      else if (
        ![
          "StaffProperties",
          "StaffProperties2",
          "Lyrics",
          // Plug-in objects such as bar labels; they draw but do not sound.
          "User",
          "Dynamic",
          "DynamicVariance",
          "Text",
          "PerformanceStyle",
          "MPC",
          "Pedal",
          "Boundary",
          "Spacer",
          "Marker",
          "Editor",
          "PageSetup",
          "PageMargins",
          "Font",
        ].includes(type)
      )
        throw new Error(
          `NWC command ${type} is not supported. Export MusicXML.`,
        );
    }
    if (ending && !used && measures.length) {
      // A final ending that runs to a closing barline ends in the last bar,
      // not in the empty bar after it.
      measures[measures.length - 1] = measures[measures.length - 1].replace(
        /<\/measure>$/,
        `<barline location="right"><ending number="${ending}" type="stop"/></barline></measure>`,
      );
      ending = "";
    }
    closeEnding();
    bar();
    if (!measures.length)
      throw new Error("NWC staff contains no playable notes.");
    return { measures, barTimes };
  };
  let converted = staves.map((staff, i) => convert(staff, i));
  if (new Set(converted.map((part) => part.barTimes.length)).size > 1) {
    // Hand-edited staves sometimes miss or add a barline. Align every staff
    // to the bar positions that most staves agree on.
    const votes = new Map<number, number>();
    for (const part of converted)
      for (const time of new Set(part.barTimes))
        votes.set(time, (votes.get(time) ?? 0) + 1);
    const barlines = new Set(
      [...votes].filter(([, n]) => n * 2 > staves.length).map(([t]) => t),
    );
    converted = staves.map((staff, i) => convert(staff, i, barlines));
    warnings.add(
      "Some NWC staves had missing or extra barlines; they were aligned to the other staves.",
    );
  }
  if (new Set(converted.map((part) => part.measures.length)).size > 1)
    padShortParts(converted, warnings);
  const parts = converted.map(
    (part, i) => `<part id="P${i}">${part.measures.join("")}</part>`,
  );
  const text = `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>${xml(title)}</work-title></work><part-list>${staves.map((s, i) => `<score-part id="P${i}"><part-name>${xml(s.name)}</part-name></score-part>`).join("")}</part-list>${parts.join("")}</score-partwise>`;
  if (text.length > LIMIT)
    throw new Error("Converted NWC exceeds the score size limit.");
  return { text, warnings: [...warnings] };
}
// A staff that stops early, or never writes the final rest bars, ends before
// the others. When its bars match the start of the longest staff, finish it
// with rest bars that keep the longest staff's meter, repeats and jumps.
function padShortParts(
  parts: { measures: string[]; barTimes: number[] }[],
  warnings: Set<string>,
) {
  const longest = parts.reduce((a, b) =>
    b.measures.length > a.measures.length ? b : a,
  );
  for (const part of parts) {
    const count = part.measures.length;
    if (
      count === longest.measures.length ||
      part.barTimes.some((time, i) => time !== longest.barTimes[i])
    )
      continue;
    for (let i = count; i < longest.measures.length; i++) {
      const source = longest.measures[i];
      const open = /^<measure[^>]*>/.exec(source)![0];
      const length = longest.barTimes[i] - (longest.barTimes[i - 1] ?? 0);
      const rest = `<note><rest/><duration>${length}</duration></note>`;
      let body = "",
        placed = false;
      const elements =
        source.match(/<(attributes|direction|note|barline)\b[\s\S]*?<\/\1>/g) ??
        [];
      for (const element of elements) {
        if (element.startsWith("<note")) {
          if (!placed) body += rest;
          placed = true;
        } else if (element.startsWith("<attributes")) {
          const time = /<time>[\s\S]*?<\/time>/.exec(element);
          if (time) body += `<attributes>${time[0]}</attributes>`;
        } else if (element.startsWith("<barline")) {
          if (!placed && !element.includes('location="left"')) {
            body += rest;
            placed = true;
          }
          body += element;
        } else if (/<sound (?!tempo)/.test(element)) body += element;
      }
      if (!placed) body += rest;
      part.measures.push(`${open}${body}</measure>`);
      part.barTimes.push(longest.barTimes[i]);
    }
    warnings.add(
      "Some NWC staves end before the others; they were completed with rests.",
    );
  }
}
export async function importNwc(
  data: ArrayBuffer,
  filename: string,
  parse?: (text: string) => Document,
): Promise<Piece> {
  const converted = nwcToMusicXml(await decodeNwc(data), filename);
  const piece = importMusicXml(
    converted.text,
    filename,
    parse?.(converted.text),
  );
  piece.source = "nwc";
  piece.importWarnings = [
    ...(piece.importWarnings || []),
    ...converted.warnings,
    "NWC converted locally to practice notation. Compare it with the original score.",
    "NWC page layout and staff mute/visibility settings are reset; review Track settings.",
  ];
  return piece;
}
