# ChoirStar

Browser-based choir practice with MIDI, MusicXML and NWC import, a rehearsal mixer, synchronized notation and piano roll, and microphone pitch feedback.

Try it at https://mu2026.github.io/ChoirStar/ . This is an early prototype, designed primarily for desktop browsers; phone usability and microphone behavior vary by device.

## Practice

Singing detection is off by default. Enable **Enable singing detection** in the hamburger menu to show singing controls, recording, pitch feedback and practice history. Listening and score practice remain available with detection off. The library **View** menu includes **Full screen** and **Zoom** (50%–200%, with a 100% reset); library zoom is separate from practice score zoom. Import uses a down arrow and Backup uses an up arrow beside **Library**.


Use the small **Import** up-arrow beside **Library** and choose **Local file** or **Web address** (also available in the hamburger menu) to add scores, then select a piece to open practice. Staff names collapse their notation; the pitch view collapses separately. Open **Mixer** to select **My part** with the microphone icon and adjust each staff's Boost, Solo, Mute and volume controls. A singing round requires an explicitly selected part and available microphone.

Click empty score space, rests or lyrics to place the cursor; clicking these during playback resumes from that position. A stopped note click or Enter/Space previews its sounding pitch without moving the cursor or scrolling the score. Drag the bar ruler to choose a repeating passage and use Escape to clear it. The Mixer includes Starting pitches, Metronome and tempo controls. Starting pitches are enabled by default and play before ordinary starts and loop iterations; ordinary starts also include a count-in. Tempo can change during playback without changing pitch.

The practice hamburger menu contains Playback, Recording, View and Tempo. Playback offers synthesized piano, choir, organ and strings, echo reduction for speakers, and optional voice monitoring. Recording selects the microphone and optional saved recording. Import warnings open from a small warning handle in the practice header.

Repeated score imports are skipped with a notice, including renamed copies and matching older library scores. Existing settings, folders and practice history are kept. Website imports report duplicates separately. Use **Reload** to refresh an existing score; changed score content can still be imported as a new piece. Existing duplicate entries are not automatically merged.

Completed target notes receive colored **Perfect**, **Great**, **OK**, **Poor** or **Missed** feedback. Pitch and available calibrated onset timing determine the grade; uncertain capture remains unassessed, and observed silence can be marked Missed. Open **Grades** in practice for tolerances and hover or focus individual notes for details. The score stays open after singing, so you can scroll through the performance. History opens saved per-note results in the same view. Timing remains experimental and repeated same-pitch syllables may have unavailable onset estimates.

Use **View → Zoom** in the practice menu, or pinch on a trackpad or touch screen, to resize the notation and pitch view from 50% to 200%; choose 100% to reset. Pinching also zooms the library. The choice lasts for the current application session. Large views scroll when the assessed staff and pitch pane cannot fit together in the viewport.

Organize pieces in folders and subfolders with drag and drop or the move selector, and undo the latest organization change. A shared score can appear in several concert folders. Removing one appearance preserves the others; removing the final appearance asks for confirmation before deleting associated practice data. Existing local singer profiles and their history remain preserved internally.

Use the small **Reload** arrow beside a piece to apply import fixes without creating a duplicate. Website imports are downloaded again from their saved original score URL. Local imports open the file picker. If a website requires sign-in or blocks direct access, Reload offers a source website link and **Choose downloaded file or export**: choose the downloaded score, or a new export made with the Export to ChoirStar helper on the signed-in source page. Folders, settings, history and recordings are retained. If the file changes the notes, parts or timing, use **Import** to add a new piece instead; Reload keeps the existing piece intact.

Use headphones for microphone practice. HTTPS and browser microphone permission are required. Bluetooth and browser processing can add latency; onset scoring is optional and requires calibration. Feedback is experimental and uncertain input is left unassessed. **Recording → Input and timing → Measure latency** guides a headphone-to-microphone measurement and independent verification before offering a correction. Use a quiet room, comfortable volume and direct monitoring off. Test audio is discarded. This checks the audio path; real singing timing and Bluetooth, wired-headphone and audio-interface behavior still require device validation.

MusicXML supports uncompressed partwise `.musicxml`/`.xml` files, multiple voices, ties, tempo/key changes and lyrics. MusicXML and NWC unfold supported nested repeats, repeat counts, numbered endings and D.C./D.S., Fine and Coda navigation. Ambiguous or unsupported navigation produces an error. Compressed `.mxl` is not supported. Grace/cue notes and unpitched percussion are omitted with notices. Notation is simplified, not a reproduction of the source page. All nonempty verses remain visible. A pale highlight suggests the current verse from repeat visits; clicking a verse number overrides that heuristic, and clicking it again restores automatic selection. MIDI notation infers short release gaps as articulation only for nearby conventional note lengths; actual playback timing is preserved.

NWC conversion runs locally for binary NWC 1.75/2.0/2.01, embedded-text NWC 2.75 and standalone `.nwctxt`. Unsupported binary versions or notation records produce readable errors. Staff transposition and octave shifts affect sounding pitches. Initial bass clefs and octave treble clefs are preserved; later clef changes use the initial display clef with a warning. Re-import older scores to apply import corrections.

## Your data

Scores, profiles, results and optional recordings stay in browser storage on your device. ChoirStar does not upload them or use analytics. GitHub Pages serves the application and receives normal web requests. Clearing site data can erase your library. Use the small **Backup** down-arrow beside **Library** or **Backup** in the library menu to export or restore data; recordings are included only when explicitly chosen. Use **View practice history** to review results and manage recordings. Different devices and site addresses have separate libraries.

No copyrighted repertoire or recordings are bundled. Test scores are synthetic.

## Build

Requires Node.js 22.12+ (or a newer compatible LTS version) and npm.

```sh
npm ci
npm test
npm run dev
```

Production build:

```sh
npm run build
npm run preview
```

For GitHub Pages under `/ChoirStar/`, build with an exact source link:

```sh
VITE_SOURCE_URL="https://github.com/MU2026/ChoirStar/tree/$(git rev-parse HEAD)" npm run build -- --base=/ChoirStar/
```

Publish only the contents of `dist/` to the `gh-pages` branch, including an empty `.nojekyll` file, and configure Pages to serve that branch's root directory. The main branch contains the corresponding source. Publication is manual; changing main alone does not deploy a new site. No server or account backend is required.

## License and provenance

GNU AGPL-3.0-only. See LICENSE, NOTICE, THIRD_PARTY_NOTICES.md and docs/upstream.md. Includes an attributed, pinned OpenVox source snapshot. ChoirStar is an independent derivative, not an official OpenVox distribution. Runtime dependency license texts are in public/licenses/. The application's Source code link identifies its exact build revision.

## Website libraries

Open **Import → Website**. Enter a repertoire page address and choose **Read page**. The catalogue lists MIDI, uncompressed MusicXML and supported NWC files with the page's headings and table groups. Filter the list, select scores and choose **Import selected**. Repeated links in different groups import only once, while preserving their separate catalogue appearances.

For a members-only website, use **Open website / sign in** to authenticate on that website. ChoirStar cannot directly read arbitrary signed-in tabs. Expand **Signed-in or blocked website?** and drag **Export to ChoirStar** to a desktop browser's bookmarks bar. Invoke that bookmark on the repertoire page to download a local catalogue with available score files, then import the resulting JSON in ChoirStar. The helper never exports credentials or uploads scores. Keep the page open until it finishes. Sites may restrict scripts/downloads; in that case save the page as HTML, enter its original URL in ChoirStar, import the HTML, and use **Open file** / **Attach file** for protected scores.

Catalogues remain in local storage and backups; embedded raw score downloads are held only for the current import session. Only imported practice scores are retained. Pages, scores and recordings are not sent to GitHub or a proxy. Direct URL imports require the source site's cross-origin permission. PDF, audio and compressed MusicXML are not supported, and linked subpages are not crawled. Grouping is inferred from page structure and may not reproduce every site's custom layout.
