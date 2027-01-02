# Bloodtracks

[Bloodtracks](https://bloodtracks.thedarkchef.workers.dev/) · [Track viewer](https://bloodtracks.thedarkchef.workers.dev/studio/) · [Read the score](web/brackaday/brackaday.blood) · [Explore the instruments](engine/keys.blood)

Bloodtracks is a code-first music workstation written in [Blood](https://blood-lang.org/). Write a song in `compose()`, then build a native renderer or a browser player from that same function. All persistent musical decisions live in Blood source.

## Repository layout

- [engine/](engine) is the reusable Blood package. It defines scores, synthesizers, vocal playback, mixing and WAV encoding. It has no dependency on the demo, filesystem or browser.
- [web/](web) contains the overview, compact player and full track viewer. Both routes share the same playback session and score updates.
- [web/brackaday/](web/brackaday) is the website's demo package. It depends on the engine and owns the composition, lyrics, samples, artwork, song tests and native and WebAssembly entry points.
- [tools/](tools) builds and checks the demo, watches for edits and runs browser tests.

## Compare instrument engines

[Original Brackaday](https://bloodtracks.thedarkchef.workers.dev/studio/) · [Blood Sound comparison](https://bloodtracks.thedarkchef.workers.dev/comparison/)

Both pages play the same Blood score, with the same notes, timing, track levels, panning and mixer. The alternate profile substitutes Blood Sound's brass section, upright bass, tenor sax and Jazz Stick kick, snare, hi-hat and crash. Caller, crowd, period spinet, Telecaster/amp, starter and car horn retain the original synthesis. Blood Sound's library includes modeled instruments and measured drum data.

**Switch while listening.** Tap the instrument version under a track name to switch just that part. The Original and Blood Sound controls above the player change all seven together. Both pages keep the same playback clock, mute and solo settings. The WAV button exports the current choices for the full song. A fresh visit starts with the preset in the URL.

The standard build compiles both profiles and publishes paired release manifests. Both profiles use Blood Sound streams. The homepage loads only the original instruments. Opening the viewer loads the other set in the background. Browsers without the real-time engine can still open either preset. Each profile follows the same authored score on hot reload. Use `BLOODTRACKS_BUILD_COMPARISON=0 ./tools/build.sh` for original-only local work. The comparison profile lives in [examples/profiles/comparison.blood](examples/profiles/comparison.blood). For native verification, build with `BLOODTRACKS_COMPARISON_NATIVE=1 ./tools/build.sh`. Run `./build/comparison-native render build/comparison-mix.wav` then `node tools/verify-comparison.mjs build/comparison-mix.wav` to confirm that all authored timing and the six retained stems agree, that the replacements produce sound, and that native and browser WAV agree.

## Website demo

**Brackaday! · Take 19** is an original two-minute hot-rod parody in 72 bars at 144 BPM. A salesman in a chrome-plated heap speaks fluent imaginary American. He calls it a Coupe de Voom. The crowd can hear the engine. All thirteen tracks, including the sputtering starter, are played by Blood in the browser. The caller sings over the band and two voices answer him an octave apart.

A walking bass and a snare on two and four drive the sales pitch. The band adds one hit every time the salesman changes gear. Read the [arrangement notes and listening tests](web/brackaday/RHYTHM.md).

Start with the [sales pitch](https://bloodtracks.thedarkchef.workers.dev/studio/#chrome), the [first rally](https://bloodtracks.thedarkchef.workers.dev/studio/#rally) or the [imaginary race](https://bloodtracks.thedarkchef.workers.dev/studio/#chase). [Shift through three gears](https://bloodtracks.thedarkchef.workers.dev/studio/#gears) to hear the salesman get stuck on his own pitch. The [breakdown](https://bloodtracks.thedarkchef.workers.dev/studio/#static) hands the song to the crowd. [Skip to the last gag](https://bloodtracks.thedarkchef.workers.dev/studio/#tag) or solo Caller, Crowd and Starter together. Press Play after following a link. Compare the [previous vocal sampler](https://github.com/igor-makarov/bloodtracks/tree/d8d095544591387e4182bc26d3783c5780bd1eee).

## Play and inspect

Choose **Play with sound** on the homepage. You can do this while the song renders. Drag the waveform to seek. **Open track viewer** takes you to the full arrangement without interrupting playback. **Overview** brings you back with the same mix and position.

Playback and WAV export use the tempo set in the score. In the viewer, press **Play** or Space. Click or drag the playhead to seek. Left and right move by one bar. Select a track name to jump to its declaration, or open **Code** to inspect the score, instruments and mixer.

On each track, the **M** button mutes it and **S** solos it. The M key toggles master output. Multiple solos can sound together. Muting takes precedence. **Reset** restores the full mix. **WAV** downloads the current selection as stereo 48 kHz PCM16. The speaker and volume controls affect listening only. No player action edits the score or writes a project file.

If the browser loses audio during playback, the player checks the master signal against the active mix and reconnects on beat. Written rests, muted output and silent selections are left alone. If the browser needs another gesture, press **Play** to resume. If the speaker or headphones go silent while the clock keeps moving, **Pause** then **Play** opens a fresh audio connection at the same position.

## Build

Requires [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) (pinned in `workspace.blood` and paired with the locked blood-sound revision), Clang 19, `wasm-ld` 19, Node.js and Python 3.12. Ordinary builds use the Python standard library. Have `blood` and the LLVM tools on your path. If the linker is versioned, set `BLOOD_WASM_LD` to its absolute path.

```sh
blood pkg fetch
blood --frozen test bloodtracks --release
./tools/build.sh
./build/bloodtracks inspect
./build/bloodtracks check
./build/bloodtracks render build/mix.wav
python3 tools/serve-realtime.py 8776
```

Open [localhost:8776](http://127.0.0.1:8776/). The browser needs HTTP to load the worker and WebAssembly. To build only the command-line renderer, run `mkdir -p build` and `blood build demo.main --release -o build/bloodtracks`.

## Live updates

Run `python3 tools/watch.py` in a second terminal alongside the static server. Save a Blood file to trigger a rebuild. Both pages follow the same release manifest. The local player checks every two seconds. A published player checks every 15 seconds while visible and checks again on focus or reconnect. Deploy the new static build to update other listeners.

The player checks a release manifest, reuses unchanged files and verifies the new Wasm, source and voice layers by SHA-256. The next take loads in a separate set of workers while the current audio plays. The player schedules the switch on the audio clock before redrawing the timeline. A 15 ms crossfade hands over at the same musical beat, even after a tempo change. Pause, loop, output volume, code view and mute/solo selections survive. The Code menu follows the source files in each build, keeping the selected file open if it still exists. Give tracks unique names so selections survive reordering. An incomplete release leaves the previous audio running and is retried automatically.

The site checks the release manifest without a cache. Versioned audio files can stay in the browser for an hour. New assets get new URLs. Checkpoints use their content hash as the filename and can stay cached for a year.

The live boundary covers compositions and their render assets. Reload for changes to the HTML or JavaScript player itself.

## Blood Sound

The [Blood Sound integration guide](engine/SOUND.md) describes the optional extended renderer: all upstream catalog instruments, drum kits, procedural Foley, effect chains, shared 3D rooms and measured impulse responses. Bloodtracks retains the original synthesis and the code-first multitrack player. The default Brackaday build uses the lean compatibility profile; run `./tools/set-sound-profile.sh extended` for new compositions using the extended API. The pinned native tool suite is available via `./tools/sound.sh`, including audio QA, calibration, live piano and DAW plugins.

## Write a piece

The [workspace](workspace.blood) links the [demo](web/brackaday/package.blood) to the [bloodtracks library](engine/package.blood). To try a different piece in the player, keep `namespace demo` and replace the `compose()` function in [brackaday.blood](web/brackaday/brackaday.blood), then rebuild. Here is a two-bar example.

```blood
pub fn compose() -> bloodtracks.Score {
    let s = bloodtracks.Score { title: "Two bars", bpm: 106, bars: 2, swing: 0.09 }
    let kick = s.track("Kick", .Kick, 0.52, 0.0, 0.03)
    let bass = s.track("Bass", .Bass, 0.38, 0.0, 0.04)
    let vox = s.track("Voice", .Lead, 0.46, -0.1, 0.22)
    s.section(0, "Call")
    s.section(1, "Answer")
    for bar in 0..s.bars {
        let t = bar.to_f64()*16.0
        s.grid(kick, t, "X.....x.X..x....")
        s.put(bass, t, 38, 3.0, 0.9)
        s.put(bass, t+7.0, 45, 1.5, 0.7)
        s.put(vox, t+4.0, 51, 2.0, 0.8, if bar==0 { "ven" } else { "shai" })
    }
    s
}
```

- `track(name, patch, gain, pan, send)` returns a lane index. Pan ranges from −1 to 1. Send feeds the room and slapback.
- `put(lane, step, midi, length, gain, syllable)` adds a note. Positions and lengths are in sixteenth notes. Fractional positions are allowed. The syllable is optional.
- `pick(lane, step, midi, length, gain, bend, palm, string_number)` plays one guitar string. Bend is optional and measured in semitones below the target pitch at the start. Set palm to true for a damped note. String 1 is high E and 6 is low E. Omit the string number for automatic fingering.
- `grid(lane, step, pattern)` reads `X` as an accent, `x` as a hit, `+` as a ghost note, `o` as a longer hit and `.` as a rest.
- `section(bar, label)` marks a zero-based bar. Add markers in order. The player numbers bars from one.
- `tape(lane, bars)` sets the length of a repeating take before its first note. Blood rounds the entire tape to the nearest audio frame. The maximum timing error is half a frame per repeat. A note starts inside the take and its release can spill across the seam. The tape wraps up to two seconds of tail.
- `level(lane, first, end, gain)` automates a microphone over a range of bars, excluding the end bar. The transition takes five milliseconds. The room continues to ring.
- `cut(lane, step)` closes a microphone for the rest of the song at an absolute sixteenth, even if the tape loops. The room decays naturally.
- `line(lane, step, syllables, spans, shape, base, level)` links a breath into a single vocal performance. Each space-separated syllable has one digit of duration in sixteenths and one digit for semitones above the base pitch. A repeatable timing variation moves the internal boundaries.

For example, replace the voice note in the example with `s.line(vox, t+4.0, "skim @ lau", "213", "463", 45)`. The [voice model](engine/voice.blood) processes every letter in sequence. Adjacent vowels glide, stops close and release, and the mouth and vocal folds carry through to the next syllable. Use `S` for sh, `T` for th and `@` for the unstressed vowel in “about”. Choir spreads five speakers in time and pitch. The voices are intentionally synthetic and the spelling system is approximate.

[Hear the studio spinet alone](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=piano#chase). Take 19 gives each key a felt hammer and up to three steel strings driving a common ribbed soundboard. [The spinet guide](engine/SPINET.md) explains how to voice the hammers, tune the strings and change the damping in Blood.

In [Chase](https://bloodtracks.thedarkchef.workers.dev/studio/#chase), the piano and tenor sax trade two-bar phrases. The sax synthesizes a pair of harmonic tables for each note and blends them as breath pressure rises. Push the note gain above 0.89 to introduce a growl. The relative strength of low harmonics was informed by [UNSW's tenor saxophone measurements](https://www.phys.unsw.edu.au/music/saxophone/tenor/index.html). The patch uses no recordings.

[Listen to the guitar alone in Rally](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=guitar#rally). The lower string bends while the upper one holds its pitch. Palm-muted notes alternate with open pairs. Take 18 uses a Telecaster-style instrument with both pickups in parallel through a Silvertone 1484-style tube amp, spring reverb, tremolo and tape echo. [The instrument guide](engine/ELECTRIC.md) covers string selection, pick thickness, pickup wiring, amp settings and model limitations.

For a crash cymbal, use `put` with MIDI 60 as the reference size. Lower notes give the impression of a larger plate. The gate controls when the drummer catches it by hand. Listen for the short choke just before the cab answers in [Tag](https://bloodtracks.thedarkchef.workers.dev/studio/#tag).

[Listen to the kit on its own](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=kit#chrome). Reset the solos to bring the band back. [Percussion acoustics](engine/ACOUSTICS.md) explains how to change a head's tension, turn the snare wires off or make a heavier cymbal. Blood synthesizes every strike. To keep dense hi-hat runs within their playback deadlines, the build saves repeated drum and hi-hat responses computed by those same models.

The built-in [patches](engine/score.blood) include [Stomp, Slack, Kick, Snare and Tom](engine/impact.blood), [Crash and Hat](engine/crash.blood), [Jingle and Shaker](engine/rattle.blood), [Bell](engine/chime.blood), [Sub](engine/kit.blood), [Bass, Clav, Brass, Organ, Tine, Pluck, Motor, DoubleBass and CarHorn](engine/keys.blood), [Piano](engine/spinet.blood), [Guitar](engine/guitar.blood), [Tenor](engine/tenor.blood), [PhysicalTenor](engine/SAXOPHONE.md), [Lead and Choir](engine/voice.blood), and [Speech and Gang](engine/sampler.blood). The opt-in `.PhysicalTenor` patch models a nonlinear reed and modal conical bore, and supports both offline and realtime playback. See [physical saxophone controls](engine/SAXOPHONE.md). Take 17 removes the handclap patch. Scores that used `.Clap` need to drop that part or choose another instrument.

The `.Motor` patch uses the note frequency as the peak firing rate of eight cylinders. Each pulse excites a pair of resonant filters. Notes shorter than 450 ms cough and die. Longer notes open the throttle and coast back down. The separate `.CarHorn` patch pairs two diaphragms with a small delay between attacks.

The `.DoubleBass` patch models a plucked string, two body resonances and the knock against the fingerboard. A gate below 84 ms gives a muted slap. Listen to Stomp, Snare and Bass together to hear how the kick and plucked string share a downbeat.

## Write a vocal part

Use `.Speech` for Caller and `.Gang` for Crowd. Alex Floarea sings the lead and the lower answer in different vocal modes. CHiAKi sings the upper answer. In [diction.blood](engine/diction.blood), `part` pairs a caption with its pronunciation. `fuse` joins syllables and `then` joins words with an optional breath. The [demo lyrics](web/brackaday/lyrics.blood) build the phrases. `automatic(gear, gear)` fits four, six, then eight syllables into the same three beats, leaving the fourth beat to the crowd. `crank` runs the first two syllables of the title as many times as the score asks before releasing the final vowel. The [score](web/brackaday/brackaday.blood) gives each verse its own rhythm. In `count_off`, the crowd gets to three before the caller. In `under_the_hood`, the mechanic answers three questions. `odometer(3)` and `standstill(3)` generate the repeated syllables in the salesman's two speed claims.

```blood
let lane = s.track("Answer", .Gang, 0.56, -0.14, 0.34)
let call = part("Brack","b r + ae k").fuse(part("a","ax"))
let reply = call.fuse(part("day","d + ey")).shout()
s.chant(lane, 16.0, reply, 53, "952", "314", 1.08)
```

`chant(lane, beat, word, key, shape, rhythm, gain)` puts the first vowel on the requested sixteenth. The opening consonants start a little earlier. Each rhythm digit counts sixteenths to the next vowel or to the end of the phrase, including the intervening consonants. The example lands its three vowels at steps 16, 19 and 20, with MIDI pitches 57, 53 and 50. It finishes at step 24.

`say(lane, step, word, length, level, key, shape, spans)` starts the entire utterance at the given step. The step and total length are in sixteenths. Use lowercase ARPAbet phones separated by spaces. A plus marks primary stress, a tilde adds a lighter accent, and `SP` marks a breath. A caret before a vowel adds a brief rockabilly hiccup near its release. Try `part("Voom","v + ^ uw m").ask()` or listen for the second question in [Static](https://bloodtracks.thedarkchef.workers.dev/studio/#static). Each pitch digit gives a semitone offset from the MIDI key, with 5 as zero. In `say`, each duration digit is a relative weight for one vowel after consonants get their share. Omit the last two arguments for automatic phrasing. Run `./build/bloodtracks dictionary` to inspect all generated readings.

The optional delivery argument to `chant` and `say` selects `.Plain`, `.Belt` or `.Soft`. A final `true` after the delivery in `chant` requests an audible intake of breath before the pickup. Leave a little space after the previous line. The [melodic contour](engine/singing.blood) sets the approach to the first note, prepares each leap and shapes the release. The two questions in [Static](https://bloodtracks.thedarkchef.workers.dev/studio/#static) use the soft delivery. Listen for the register flip on the second one.

### Voicebank

The [Blood sampler](engine/performance.blood) uses 110 contextual samples, including 50 for Caller. The three BTV4 files in `web/brackaday/assets/` contain mono 24 kHz IMA ADPCM audio with a marker and reference pitch for each vowel. A word can have multiple performances. When the score changes, Blood finds the closest performance of the pronunciation for that role, then retunes and stretches the individual syllables. Unchanged takes skip this processing. Blood places each event on the timeline, shapes the mic signal and mixes the voices with the band. There is no inference engine or complete song recording in the browser.

#### Changing the song

Change a pitch digit, timing, gain, track order or tempo and rebuild normally. Large pitch and time changes can stretch a voice unnaturally. Re-record for best quality after large changes, or when editing the detailed bends in `singing.blood`. A new pronunciation, another role or a new delivery needs a matching recording. The build checks coverage and stops before publishing if one is missing. The previous BTV3 diphone reader remains available for older scores.

#### Recording new samples

Obtain [Alex Floarea DS v108](https://github.com/AlexFloareaVT/Alex_Floarea_DS/releases/tag/v108) and [CHiAKi v1.8.3](https://huggingface.co/chiakic/chiaki-diffsinger/tree/f4d69e5f1640d11328973c00a609455350479ed4). Read the bundled terms and credits. Unpack the instruments outside the repo, in `Alex_Floarea_DS_v108/` and `Chiaki/` under one directory. The following optional offline step uses a local CPU. It reads both instruments from disk and replaces the three generated banks.

```sh
python3 -m pip install numpy==2.3.5 scipy==1.17.0 onnxruntime==1.32.0
export BLOODTRACKS_SINGERS=/path/to/instruments
mkdir -p build
blood build demo.main --release -o build/bloodtracks
python3 tools/singers.py --source "$BLOODTRACKS_SINGERS"
./tools/build.sh
```

With this variable set, the build script also makes a new set automatically when coverage fails. Run `./build/bloodtracks casting` to inspect the score's phoneme boundaries, note markers and 5 ms pitch curve. The [recording tool](tools/instrument.py) applies the timing and pitch to the two DiffSinger instruments. Diffusion can vary between renders, so commit the chosen bank files with the score. Read the [listening notes](web/brackaday/VOCALS.md) for the tradeoffs behind this take.

## Rendering

[The studio](engine/studio.blood) renders each lane to a dry mono stem, mixes selected stems into stereo and encodes WAV. The native CLI and [WebAssembly exports](web/brackaday/browser.blood) call those same functions. [Display math](web/brackaday/viewer.blood) also runs in Blood. The browser host handles DOM, canvas, worker messages, the Web Audio clock, audio output and file downloads. It receives a read-only JSON snapshot in memory to label the timeline. The displayed source files are build outputs for reading.

The offline worker runs for WAV export and fallback playback on browsers without shared audio memory. It renders each take once per request. A full-length mono track costs four bytes per frame. A loop uses only its recorded duration. This score uses about 140 MB for thirteen dry tracks, plus the full stereo mix, effect and playback buffers. Up to 24 tracks are supported. Very long scores can still exhaust a phone's memory. The `warmth` field ranges from zero to one and controls the mixer's low-mid emphasis and high-frequency roll-off.

## Verify and publish

With Node.js, run `node tools/verify.mjs build/mix.wav` after rendering the native file. This checks the import-free Wasm module, signal bounds, repeatability, mute and solo masks, and PCM agreement. Append the previous build's directory to compare every stem outside the percussion sample for sample. Append `guitar` or `piano` after that directory to exclude just that instrument from the comparison. The optional `node tools/player.cjs http://127.0.0.1:8776/studio/ build/mix.wav` test uses Playwright and Chromium with the local server running. Set `CHROMIUM` to use a system browser executable. Run `./tools/test-live.sh` with the same server to build a temporary score with a new tempo, melody, syllable lengths and track order, simulate a broken release, then verify two swaps in the viewer and one during homepage playback. It checks the audio clock, track remapping, bank reuse and paused playback.

Run `node tools/landing.cjs` to test a tap during loading, the waveform scrubber, mute and unmute, lost signal recovery and navigation without replacing the audio source. Run `node tools/recovery.cjs` with the local server running to test lost audio connections, foreground recovery, blocked resumes, intentional mute and a silent solo passage. Run `node tools/kit.cjs` to verify the kit-only link and the return to the full mix. Set `SOLO_GUITAR=1` for the Rally guitar link or `SOLO_PIANO=1` for the Chase piano link. Set `KIT_LOOPS=2` to monitor the output through two loops of the solo selection and two loops of the full band. Prefix any of these three commands with `WEBKIT=1` for Playwright WebKit.

The [Cloudflare configuration](wrangler.toml) publishes `dist/` as Workers Static Assets. Use the pinned Wrangler from `package-lock.json` and the CI build script on Linux x86-64:

```sh
npm ci
npm run build
npm run deploy
```

The build installs the pinned Blood 0.0.29 Linux release after verifying its SHA-256, selects Clang/LLD 19, runs engine and demo tests, builds native and WASM from the frozen dependency lock, and verifies the rendered output and deterministic stems. The deploy step is reached only on a successful build. Nothing in this process changes the score or regenerates the voicebanks.

For [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), connect GitHub `igor-makarov/bloodtracks` to the existing `bloodtracks` Worker. Set production branch `main`, project root `/`, build command `npm run build`, deploy command `npm run deploy`, and `NODE_VERSION=22.22.0` (or a compatible newer Node.js version). Leave Preview builds disabled unless explicitly wanted. Cloudflare provides the build token; do not commit or expose credentials. The production site stays on its previous version whenever a build or verification fails.

Keep rendered mixes, the original voice models, build outputs and credentials out of Git. Commit the small voice layers alongside any score that needs new performances.

## Credits

Synthetic vocals by [Alex Floarea](https://github.com/AlexFloareaVT/Alex_Floarea_DS) and [CHiAKi](https://chiaki.ch/en/character/chiaki) (DiffSinger). See the [voice credits](licenses/Voicebank.txt).

The code-first workflow follows Bloodshot. The browser build follows the client-rendered Jaffa 1944 project. Oscillators, filters, envelopes and parts of the drum and sub voices adapt [Retake's DSP](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/engine/dsp.blood) and [modern instruments](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/instruments/modern.blood), © 2026 nodetool-ai, under the [MIT license](licenses/Retake.txt). The typography follows the Blood site. [Anton](licenses/Anton.txt) and [OpenMono](licenses/OpenMono.txt) ship under the SIL Open Font License.

## Real-time playback

The [homepage](https://bloodtracks.thedarkchef.workers.dev/) and [track viewer](https://bloodtracks.thedarkchef.workers.dev/studio/) share a single real-time transport. All 13 original parts run as Blood Sound `Playable` lanes. The [comparison](https://bloodtracks.thedarkchef.workers.dev/comparison/) uses that same transport with seven alternate instruments. The first page includes a read-only preview of the arrangement drawn from the actual instrument peaks. The interactive mixer takes its place once the verified files arrive. Production builds bundle the player into the page with esbuild and include the initial release manifest. This avoids a separate request for each module before startup. Failed downloads trigger retries after one, two and four seconds, followed by regular polling. The browser loads the WebAssembly engine, three original voice sources and a small file containing guitar circuit history and vocal splice positions. The build computes those starting conditions from the same score, then identifies every asset by its SHA-256 digest. No song or track recording is shipped.

Five workers on the original and ten on the comparison run the instrument models in 128-frame blocks at 48 kHz. The viewer adds seven comparison workers or three original workers for the switchable tracks. They follow the same sample clock. A change blends the two dry signals for 720 frames (15 ms) before the shared mixer. Switching back mid-fade reverses it at the current level. The workers can lead the mixer by up to 24,576 frames (512 ms). The stomp and snare worker and the comparison models have room for twice that during overlapping seeks. The extra capacity does not delay the first block or the live mix. While paused, they keep prepared instrument state available. Identical percussion hits can reuse the result of an earlier strike. Each worker limits cached responses to 4 MiB per percussion lane. Each new variation goes through the physical model. The Blood mixer applies level changes, mutes, stereo placement and master effects in score order. A mute has no effect on the instrument's physical history.

The AudioWorklet pulls only the current 128 frames. Mute changes apply to the live mix without waiting for workers to flush their input queues. There is no queue of finished stereo packets beyond the browser's own audio buffers. A worker missing its deadline produces a visible error and stops playback. The allocation counter measures the Blood engine after setup. Device gaps come from the browser where available. The main player asks the browser for an 64 ms playback buffer. Hardware and the browser determine actual output delay. These tests measure song playback. They do not establish live MIDI monitoring latency.

Run `node tools/verify-tempo.mjs` to check durations and kick timing. Append a native 125 BPM WAV path to compare every sample against the real-time instrument groups and mixer.

The [diagnostics page](https://bloodtracks.thedarkchef.workers.dev/realtime/) exposes the device and engine counters. Its [direct mode](https://bloodtracks.thedarkchef.workers.dev/realtime/?direct) puts every instrument in the callback and can stutter. For local testing use `tools/serve-realtime.py` to serve the isolation headers in `dist/_headers`. The main pages use offline playback if shared memory or AudioWorklet is unavailable. Both profiles retain an independent offline renderer for WAV export and regression testing.

### Seeking

[The time renderer](web/rt-slice.mjs) exposes `renderer(release)`, which returns an asynchronous `audio(t, duration, selection)` function. Times are in seconds and round to the nearest frame at 48 kHz. It returns two planar Float32Arrays. The [regression test](tools/verify-seeks.mjs) shows how to supply the module, voice bank, initial state, layout and checkpoint loader. Live playback uses the same restore and replay routines on independent workers.

- **Analytical evaluation** finds the current bar, notes and local ages from the target frame. Organ and tine waveforms can be evaluated directly. Other voices reconstruct only the individual notes still sounding.
- **Cached simulation** lets a repeated drum or cymbal strike use the same physical response when preset, variation and duration match. The build includes a 708,160-byte table of repeated hi-hat responses for this demo. An optional 3,048,960-byte table of stomp and snare responses downloads at low priority. Playback can start before it arrives. Neither table contains the rhythm or arrangement. Missing responses are simulated as needed and reused on exact repeats within a worker. Each release has its own cache.
- **Checkpoints** save the guitar circuit, cabinet, spring, piano soundboard and stereo mixer's delay and filter memories once per second. On the comparison page they also save the upstream instrument and drum bus state. The build writes versioned, compressed arrays of numbers. A full-mix jump downloads just the preceding checkpoint, reconstructs overlapping voices and runs forward less than a second. The next block starts at the requested sample even when that sample falls inside a 128-frame block.

A mix of both instrument sets or a different mute or solo selection cannot use a preset's room history. Those jumps instead rebuild at least the preceding four seconds of selected inputs, or start at zero for earlier positions. Muted groups can use a second, closer checkpoint so they stay ready for unmute. Very faint floating-point reverb tails may differ in a soloed rest. The full mix is tested bit for bit. A change of position or release leaves the old audio playing until the new graph is ready.

### Regression tests

Run these after building. Use a known-good earlier WebAssembly build as the reference for an independent comparison.

```sh
blood --frozen test bloodtracks --release -k realtime
node tools/verify-realtime.mjs dist/engine.wasm
node tools/verify-models.mjs
node tools/compare-output.mjs previous-engine.wasm dist/engine.wasm 0
node tools/verify-stream.mjs previous-engine.wasm
ALL_SEEKS=1 node tools/verify-seeks.mjs previous-engine.wasm
RT_WALL=1 node tools/verify-stream.mjs previous-engine.wasm
node tools/full-realtime-oracle.mjs previous-engine.wasm dist/engine.wasm
# Strict synchronous deadline check for the unbuffered direct experiment
RT_STRICT_DEADLINE=1 node tools/full-realtime-oracle.mjs previous-engine.wasm dist/engine.wasm
python3 tools/serve-realtime.py 8000
# In another terminal with Playwright and Chromium installed
# The startup test uses a packaged build (npm ci before building).
CHROMIUM_PATH=/path/to/chromium node tools/startup.cjs http://127.0.0.1:8000/studio/
# Independent mixed reference for the live switch, seek, WAV and device tests
RT_MIXED_REFERENCE=build/mixed node tools/verify-comparison.mjs
CHECK_WAV=build/mixed.wav CHROMIUM_PATH=/path/to/chromium node tools/switch-browser.cjs http://127.0.0.1:8000 build/mixed.f32
RT_PATH=/studio/ RT_STRESS=1 RT_MODELS="Bass,Stomp,Tenor sax" CHROMIUM_PATH=/path/to/chromium node tools/realtime-playback.cjs http://127.0.0.1:8000 build/mixed.f32
CHROMIUM_PATH=/path/to/chromium node tools/realtime-browser.cjs http://127.0.0.1:8000
CHROMIUM_PATH=/path/to/chromium node tools/seek-browser.cjs http://127.0.0.1:8000/ previous-engine.wasm
RT_PATH=/studio/ RT_STRESS=1 CHROMIUM_PATH=/path/to/chromium node tools/realtime-playback.cjs http://127.0.0.1:8000 previous-engine.wasm
```

The native tests cover all 26 non-recorded patches, overlapping strikes, loop tails, changing mute masks, unusual block sizes and seeking. The full-score tests include both recorded-source voice patches. The worker regression compares every stereo sample and checks the engine allocation counters. Its wall-clock mode reports synchronous call times separately from starvation at the consumer. The direct deadline test rejects even one call longer than 128/48 ms.

Repeat the stress test with `RT_PATH=/` for the homepage. The default path is the diagnostics player. The browser smoke test exercises playback, pause, resume, stop and the direct AudioWorklet. The full two-minute test requires Chromium with playback statistics. It captures the real AudioWorklet output in a test-only buffer and checks cold startup, exact sample agreement, wall-clock duration, late inputs and device underruns. With `RT_STRESS=1` it blocks the main thread for 250 ms six times while the song plays. Hardware and operating system scheduling affect the results. Run performance checks separately from compilation.
