# Blood Sound integration

Bloodtracks 0.16 adds the upstream [`sounds`](https://github.com/anomalyco/blood-sound) package as a pinned, capability-free dependency. The commit and package hash are fixed in `package.lock`; run `blood pkg lock` only when intentionally changing the pin. Both the engine and demo depend on the same package. Blood 0.0.29 is required.

## Same score, additional instruments

The original 27 patches, dry mono stems, stereo mixer, voicebanks, and 48 kHz/16-bit WAV export remain the default. New sounds are opt-in; do not replace a legacy patch unless you mean to change the timbre. Run `./tools/set-sound-profile.sh extended` for a score using any of these features. This copies the extended entry-point profile into `web/brackaday/profile.blood` as an ordinary source edit. Brackaday uses the legacy profile (`./tools/set-sound-profile.sh legacy`), which has no references to the extended render functions, so listeners need not download the full catalog. The lean renderer rejects an extended score instead of silently dropping its lanes or effects. Both profiles use the same native and WebAssembly functions, metadata, transport, hot-reload mechanism and player.

```blood
let s = bloodtracks.Score { title: "Sketch", bpm: 120, bars: 2 }
let keys = s.sound_track("Keys", "rhodes_mk1", 0.35, -0.2, 0.08)
s.put(keys, 0.0, 60, 7.0, 0.8)
s.put(keys, 0.0, 67, 7.0, 0.75)
s.pedal(keys, 0.0, 0.8)
s.pedal(keys, 7.2, 0.0)
let kick = s.drum_track("Kick", .StudioTight, .Kick, 0.35)
s.grid(kick, 0.0, "X.......x.......")
let click = s.foley_track("Wood", "wood_tap", 0.25, 0.2)
s.put(click, 4.0, 60, 1.0, 0.8)
s.tracks[keys].effects.then(.Eq(sounds.EqSpec { hp_hz: 80.0 }))
s.effects.then(.Eq(sounds.EqSpec { hp_hz: 25.0 }))
```

- `sound_track`: every ID returned by `sounds.all_instrument_entries()`, including Score synths. Existing `put`, `tape`, `grid`, `cut`, `level`, and track masking work. Actual note starts in seconds come from the already swung, sample-stamped score. Gain is normalized to `[0,1]` as velocity; channel gain remains separate. `sound` on the track contains tuning, synth macro controls and pedal events. A complete custom `sounds.Timeline` can be supplied to `sound.timeline` for catalog instruments (not the ten Score-only synths), allowing upstream bends, touch, pedals and parameter gestures. This replaces the note-driven synthesis; ordinary `put` events remain the display metadata in that case.
- `drum_track`: every `DrumKitStyle` and `DrumPiece`, with full kit spec accessible via `sound.drums`. Each lane is a single piece; use separate lanes for independent mixing. An open gate requests open hi-hats. Use raw `sounds.render_drum_kit` for coupled multi-piece kits, flam/zone/roll and more expressive shared-body interactions.
- `foley_track`: every ID returned by `sounds.sfx_catalog()`. A note represents a cue, with event seed, velocity and gate duration. Extra per-lane settings use `sound.foley`.
- Track or master `effects` accepts any upstream `ChainSpec` stage, including the extended effects. The adapter prepares it once and processes 64-frame blocks, compensating declared processing latency and limiting output to the authored stem or song duration. Track processing is mono before the familiar pan/send mix; master processing remains stereo. Default empty chains bypass processing entirely. The fixed length deliberately trims effect tails beyond the authored song; add bars to allow a longer decay.
- `s.sound_room` can be set to `.Some(bloodtracks.SoundRoom { spec: sounds.Room3dSpec.vanguard_club(), sources: [...], mics: [...], mix: 0.35 })`. Provide a `StageSource` for each lane in order and at least one `StageMic`. A measured IR can be supplied via `measured`. Room output is blended over the legacy mix; mask, channel gain automation, cuts and loop lengths are respected. The unchanged mixer remains in use if no room is configured.

The upstream output is stereo; the Bloodtracks lane ABI deliberately collapses it to mono (average of channels) so existing timelines, stem buffers and pan/send semantics remain authoritative. The stereo `sounds.Piece` and `sounds.Studio` APIs retain their full stereo output when used directly. `sounds.BeatClock`, `Motif`, `Piece`, and `Timeline` are accessible in the demo; Bloodtracks' existing transport still has one BPM/meter. Use the upstream `Piece` for changing tempo/meters, arbitrary continuous automation, and native multi-instrument arrangements. They are not silently flattened into the existing DAW timeline. `./tools/render-piece.sh examples/tempo_piece.blood build/tempo-piece.wav` runs a standalone, pinned 24-bit Piece example with a tempo ramp, changing meter, motifs, instrument automation and pedaling.

## Native tools, QA, live playing and DAWs

`./tools/sound.sh` fetches the exact locked upstream commit into `build/` and delegates to its own CLI. It does not alter Bloodtracks or the browser assets. Use absolute input and output paths because the upstream commands execute in their own working directory.

```sh
./tools/sound.sh instruments
./tools/sound.sh drums --list
./tools/sound.sh sfx --list
./tools/sound.sh qa "$PWD/build/mix.wav" --json
./tools/sound.sh spec "$PWD/build/mix.wav" "$PWD/build/qa.png"
./tools/sound.sh live-wasm
./tools/sound.sh plugins-build
./tools/sound.sh studio serve
```

The native suite also includes voice repair, analysis and prosody, audio calibration and fitters, the full live piano, MIDI and DAW plugin toolchains. This is an upstream invocation, not a reimplementation or bundling of native plugin binaries into the browser website. Platform requirements are upstream's (see the pinned `plugins/README.md` and `live/README.md`). Realtime block synthesis is available through the upstream native/AudioWorklet APIs; Bloodtracks' existing viewer intentionally continues to render stems in a worker so seek, mute/solo, crossfades and downloads retain their behavior.

The embedded tables and impulse responses require the upstream notices to accompany redistributions. They are copied unchanged into `licenses/` and distributed with `dist/` by the build script.

## Verify

- `blood --frozen test bloodtracks --release`: existing renderer and adapter tests.
- `./tools/test-reference.sh`: native byte-for-byte and browser Float32-stem/PCM comparisons against the unchanged Take 19 code compiled with the upgraded toolchain.
- `./tools/test-sound.sh`: separate original four-lane sketch using legacy and upstream instruments, effects, Foley, and drums; builds native and WASM, checks deterministic stems, isolation and native/browser PCM agreement.
- `./tools/build.sh`, `node tools/verify.mjs build/mix.wav`, and the existing Playwright player/recovery/hot-reload tests remain the publication gate.

On a constrained build machine, `BLOODTRACKS_TEST_TIMEOUT_MS=120000 ./tools/test-live.sh` extends the Playwright readiness deadline without changing the assertions or production player. `VERIFY_ALL_STEMS=1 node tools/verify.mjs build/mix.wav` additionally rerenders every stem, rather than only the instrument regression groups.

### Migration baseline

The compatibility regression reference is Brackaday Take 19 at `180a34f`, compiled with Blood 0.0.29. Compared with that reference, the integration preserves the full native WAV byte-for-byte and every Float32 stem and tested browser mix. Compared with the original 0.0.23 compiler, 534 of 11,520,000 PCM samples differ by one 16-bit quantization step; no additional PCM differences are introduced by the integration itself.

The default WASM is about 313 KiB (without the existing voicebank files); linking the full extended renderer for the four-lane sketch produces about 18 MiB. Both builds render their respective native and browser outputs sample-exactly.


## Real-time profiles

The original and comparison share the score, mixer and Web Audio transport.
`engine/stream.blood` compiles each prepared lane into frame-stamped Blood Sound
cues. Simultaneous changes share a cue. Blood Sound splits the audio block at
the cue and calls the lane's `Playable` implementation. The instrument keeps its
original dynamics, fractional tuning and release history. A seek starts from
a pristine partition and rebases the remaining events to the new playhead.

The comparison build runs `tools/sound/stage.py` after the frozen original
build. It stages a private copy of the verified, pinned package in
`build/comparison-src`. The adapter needs access to the same internal timeline,
chair arrangement, drum scheduling and bus functions as the offline bounce.
The package cache and upstream repository stay unchanged. The lean build
omits the extra catalog models.

### Using only Blood Sound instruments

From the repository root, after fetching the locked dependencies, run
`python3 tools/sound/stage.py --library build/my-library` with a new or
empty destination. This creates a Blood workspace with the adapted
`pkg/sounds` and `engine` packages. Add your package to its workspace
members. The standalone stream needs only `Dep { name: "sounds" }`.
The multitrack score and transport also need `Dep { name: "bloodtracks" }`.
Neither path needs a demo score, voice recordings or a native instrument.

**One pass.** Use `sounds.BtStream.open` with `tenor_sax`, `upright_bass`
or `brass_section`. Pass the duration in frames at 48 kHz. For a closed
drum schedule, use `sounds.BtStream.drums(hits,kit,frames)`. Pull stereo
blocks of 64 frames into an existing buffer. Stop at the requested frame
and trim the last block if necessary. For example, inside a function
that propagates `sounds.SoundError` and takes a slice of SynthNote values,

```blood
let stream=sounds.BtStream.open("tenor_sax",notes,[],48000,120.0,0.0,42)?
let block=sounds.StereoBlock {}
for i in 0..750u64 {
    stream.next(mut block)
    // Consume block.l and block.r before the next pull.
}
```

This path prepares the events without scanning the performance or
allocating a second instrument. The caller controls output level. The
brass section returns its raw mix, before the offline peak ceiling.
The schedule is fixed at open time. Adding live MIDI events requires a
different interface. The independent example in
[stream_fixture.blood](../tools/sound/stream_fixture.blood) covers the
three pitched models and two multi-piece drum schedules.

**Scores and exact loops.** Use `Score.sound_track` for the same dry
models or `Score.drum_track` for dry Jazz Stick pieces. Ordinary
non-looping lanes use one model and the standard end fade. A loop set
with `Score.tape` must span at least two seconds and a whole number of
64-frame blocks. Each drum lane has its own kit and bus. The adapter
examines the expanded hit schedule, including flams, before decoding
tables. A schedule using only measured voices omits the per-slot
physical plate delay lines. The live, freely triggerable upstream kit
keeps its full set of resources.

Compute `bloodtracks.realtime_checkpoint(score,b"")` once per score
revision. It includes the brass peak gain and state carried over from
the previous loop. Without a seed, exact loops and the brass ceiling
require a preparation pass at open. Pass the seed to `Realtime.prepared`
or `Realtime.partition`. Call `rewind_catalog()` to restore the start
in place before a replay or `locate`. It returns false without modifying
external, empty or mixed native/catalog partitions. Lower-level tapes
expose `BtTape.rewind()`. Never reuse a handle across score revisions.
Web workers retain at most one idle instance per group and release.

`tools/sound/state.py` generates typed walks over the pinned dry models.
Rebuild the seed, entrances and seek files together whenever the score,
adapter or dependency changes. Snapshots store numeric differences from
the prepared instrument. Changes to prepared geometry can change their
indices. Custom timelines, arbitrary effects and Foley continue to use
the extended offline renderer.

Run `./tools/test-adapter.sh` to build both stand-alone consumers, time
the first block and rewind, and compare the 11-lane score against the
offline output through the production streaming mixer. Timings exclude
module compilation and asset transfer. The tests check sample equality
and zero allocations on the audio path without imposing a host-specific
timing threshold.

Run the live comparison tests after a full build.

```sh
export RT_MODULE=build/comparison-engine.wasm RT_DIR=dist/comparison
node tools/verify-stream.mjs "$RT_MODULE"
node tools/verify-seeks.mjs "$RT_MODULE"
RT_PATH=/comparison/ RT_STRESS=1 node tools/realtime-playback.cjs http://127.0.0.1:8776 "$RT_MODULE"
node tools/seek-browser.cjs http://127.0.0.1:8776/comparison/ "$RT_MODULE"
```
