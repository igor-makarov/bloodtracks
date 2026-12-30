# Bloodtracks

[Play Switchboard](https://bloodtracks.thedarkchef.workers.dev/) · [Read the score](src/switchboard.blood) · [Explore the instruments](src/keys.blood)

Bloodtracks is a code-first music workstation written in [Blood](https://blood-lang.org/). Write a song in `compose()`, then build a native renderer or a browser player from that same function. All persistent musical decisions live in Blood source.

**Switchboard** is an original 24-bar funk demo. A synthetic lead trades invented, English-sounding syllables with a two-part chorus over brass, clavinet, bass and drums. Both voices use glottal pulses, filtered noise and moving formants. The program synthesizes every sound on the listener's device.

## Play and inspect

Press **Play** or Space. Click or drag the playhead to seek. Left and right move by one bar. Select a track name to jump to its declaration, or open **Code** to inspect the score, instruments and mixer.

**M** mutes a track and **S** solos it. Multiple solos can sound together. Muting takes precedence. **Reset** restores the full mix. **WAV** downloads the current selection as stereo 48 kHz PCM16. The speaker and volume controls affect listening only. No player action edits the score or writes a project file.

## Build

Tested on Linux with [Blood 0.0.23](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af), Clang 19 and `wasm-ld` 19. Have `blood` and the LLVM tools on your path. If the linker is versioned, set `BLOOD_WASM_LD` to its absolute path.

```sh
blood test --release
./tools/build.sh
./build/bloodtracks inspect
./build/bloodtracks check
./build/bloodtracks render build/mix.wav
python3 -m http.server 8776 --directory dist --bind 127.0.0.1
```

Open [localhost:8776](http://127.0.0.1:8776/). The browser needs HTTP to load the worker and WebAssembly. To build only the command-line renderer, run `mkdir -p build` and `blood build --release -o build/bloodtracks`.

## Write a piece

Replace the body of the score by editing `compose()` in [src/switchboard.blood](src/switchboard.blood), then rebuild. Here is a complete two-bar example.

```blood
pub fn compose() -> Score {
    let s = Score { title: "Two bars", bpm: 106, bars: 2, swing: 0.09 }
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
- `grid(lane, step, pattern)` reads `X` as an accent, `x` as a hit, `+` as a ghost note, `o` as a longer hit and `.` as a rest.
- `section(bar, label)` marks a zero-based bar. Add markers in order. The player numbers bars from one.
- [Patch](src/score.blood) includes Kick, Snare, Clap, Hat, Shaker, Tom, Bass, Sub, Clav, Brass, Organ, Tine, Bell, Pluck, Lead and Choir. [The voice model](src/voice.blood) reads a rough phonetic spelling one syllable at a time.

## Rendering

[The studio](src/studio.blood) renders each lane to a dry mono stem, mixes selected stems into stereo and encodes WAV. The native CLI and [WebAssembly exports](src/browser.blood) call those same functions. [Display math](src/viewer.blood) also runs in Blood. The browser host handles DOM, canvas, worker messages, the Web Audio clock, audio output and file downloads. It receives a read-only JSON snapshot in memory to label the timeline. The displayed source files are build outputs for reading.

The worker renders the entire arrangement before playback. Stems cost four bytes per sample per track, plus the mix and playback buffers. This version supports up to 24 tracks and suits short pieces. Long scores can exhaust a phone's memory. The vocal patches sound synthetic.

## Verify and publish

With Node.js, run `node tools/verify.mjs build/mix.wav` after rendering the native file. This checks the import-free Wasm module, signal bounds, repeatability, mute and solo masks, and PCM agreement. The optional `node tools/player.cjs http://127.0.0.1:8776/ build/mix.wav` test uses Playwright and Chromium with the local server running. Set `CHROMIUM` to use a system browser executable. The UI test exercises the bundled demo.

The [Cloudflare configuration](wrangler.toml) publishes `dist/` as Workers Static Assets. After a successful build, deploy with `wrangler deploy` under your own Cloudflare account. Generated audio, build outputs and credentials stay out of Git.

## Credits

The code-first workflow follows Bloodshot. The browser build follows the client-rendered Jaffa 1944 project. Oscillators, filters, envelopes and parts of the drum and sub voices adapt [Retake's DSP](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/engine/dsp.blood) and [modern instruments](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/instruments/modern.blood), © 2026 nodetool-ai, under the [MIT license](licenses/Retake.txt). The typography follows the Blood site. [Anton](licenses/Anton.txt) and [OpenMono](licenses/OpenMono.txt) ship under the SIL Open Font License.
