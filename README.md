# Bloodtracks

[Play Brackaday!](https://bloodtracks.thedarkchef.workers.dev/) · [Read the score](src/brackaday.blood) · [Explore the instruments](src/keys.blood)

Bloodtracks is a code-first music workstation written in [Blood](https://blood-lang.org/). Write a song in `compose()`, then build a native renderer or a browser player from that same function. All persistent musical decisions live in Blood source.

**Brackaday! · Take 14** is an original hot-rod parody in 72 bars at 125 BPM. A salesman in a chrome-plated heap speaks fluent imaginary American. He calls it a Coupe de Voom. The crowd can hear the engine. All fourteen tracks, including the sputtering starter, are played by Blood in the browser. The voices use a 1.48 MB bank of individual sound transitions.

Start with the [sales pitch](https://bloodtracks.thedarkchef.workers.dev/#chrome), the [first rally](https://bloodtracks.thedarkchef.workers.dev/#rally) or the [imaginary race](https://bloodtracks.thedarkchef.workers.dev/#chase). [Shift through three gears](https://bloodtracks.thedarkchef.workers.dev/#gears) to hear the salesman get stuck on his own pitch. The [breakdown](https://bloodtracks.thedarkchef.workers.dev/#static) hands the song to the crowd. [Skip to the last gag](https://bloodtracks.thedarkchef.workers.dev/#tag) or solo Caller, Crowd and Starter together. Press Play after following a link. Compare [Take 13](https://github.com/igor-makarov/bloodtracks/tree/c7ff85da054cd96710b9f6303a1491a37f329d9a) for the previous stereo mix and crowd.

## Play and inspect

Press **Play** or Space. Click or drag the playhead to seek. Left and right move by one bar. Select a track name to jump to its declaration, or open **Code** to inspect the score, instruments and mixer.

**M** mutes a track and **S** solos it. Multiple solos can sound together. Muting takes precedence. **Reset** restores the full mix. **WAV** downloads the current selection as stereo 48 kHz PCM16. The speaker and volume controls affect listening only. No player action edits the score or writes a project file.

If the browser loses audio during playback, the player checks the master signal against the active mix and reconnects on beat. Written rests, muted output and silent selections are left alone. If the browser needs another gesture, press **Play** to resume. If the speaker or headphones go silent while the clock keeps moving, **Pause** then **Play** opens a fresh audio connection at the same position.

## Build

Tested on Linux with [Blood 0.0.23](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af), Clang 19, `wasm-ld` 19 and Python 3.12. Ordinary builds use the Python standard library. Have `blood` and the LLVM tools on your path. If the linker is versioned, set `BLOOD_WASM_LD` to its absolute path.

```sh
blood test --release
./tools/build.sh
./build/bloodtracks inspect
./build/bloodtracks check
./build/bloodtracks render build/mix.wav
python3 -m http.server 8776 --directory dist --bind 127.0.0.1
```

Open [localhost:8776](http://127.0.0.1:8776/). The browser needs HTTP to load the worker and WebAssembly. To build only the command-line renderer, run `mkdir -p build` and `blood build --release -o build/bloodtracks`.

## Live updates

Run `python3 tools/watch.py` in a second terminal alongside the static server. Save a Blood file to trigger a rebuild. The local player checks every two seconds. A published player checks every 15 seconds while visible and checks again on focus or reconnect. Deploy the new static build to update other listeners.

The player checks a release manifest, reuses unchanged files and verifies the new Wasm, source and voice layers by SHA-256. A second worker renders the next take while the current audio plays. A 15 ms crossfade hands over at the same musical beat, even after a tempo change. Pause, loop, output volume, code view and mute/solo selections survive. The Code menu follows the source files in each build, keeping the selected file open if it still exists. Give tracks unique names so selections survive reordering. An incomplete release leaves the previous audio running and is retried automatically.

The live boundary covers compositions and their render assets. Reload for changes to the HTML or JavaScript player itself.

## Write a piece

Replace the body of the score by editing `compose()` in [src/brackaday.blood](src/brackaday.blood), then rebuild. Here is a complete two-bar example.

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
- `pick(lane, step, midi, length, gain, bend, palm)` plays one guitar string. Bend is optional and measured in semitones below the target pitch at the start. Set palm to true for a damped note.
- `grid(lane, step, pattern)` reads `X` as an accent, `x` as a hit, `+` as a ghost note, `o` as a longer hit and `.` as a rest.
- `section(bar, label)` marks a zero-based bar. Add markers in order. The player numbers bars from one.
- `tape(lane, bars)` sets the length of a repeating take before its first note. Choose a whole number of frames, such as six bars at 108 BPM. A note starts inside the take and its release can spill across the seam. The tape wraps up to two seconds of tail.
- `level(lane, first, end, gain)` automates a microphone over a range of bars, excluding the end bar. The transition takes five milliseconds. The room continues to ring.
- `cut(lane, step)` closes a microphone for the rest of the song at an absolute sixteenth, even if the tape loops. The room decays naturally.
- `line(lane, step, syllables, spans, shape, base, level)` links a breath into a single vocal performance. Each space-separated syllable has one digit of duration in sixteenths and one digit for semitones above the base pitch. A repeatable timing variation moves the internal boundaries.

For example, replace the voice note in the example with `s.line(vox, t+4.0, "skim @ lau", "213", "463", 45)`. The [voice model](src/voice.blood) processes every letter in sequence. Adjacent vowels glide, stops close and release, and the mouth and vocal folds carry through to the next syllable. Use `S` for sh, `T` for th and `@` for the unstressed vowel in “about”. Choir spreads five speakers in time and pitch. The voices are intentionally synthetic and the spelling system is approximate.

In [Chase](https://bloodtracks.thedarkchef.workers.dev/#chase), the piano and tenor sax trade two-bar phrases. The sax synthesizes a pair of harmonic tables for each note and blends them as breath pressure rises. Push the note gain above 0.89 to introduce a growl. The relative strength of low harmonics was informed by [UNSW's tenor saxophone measurements](https://www.phys.unsw.edu.au/music/saxophone/tenor/index.html). The patch uses no recordings.

Listen to the [guitar under the hood](https://bloodtracks.thedarkchef.workers.dev/#hood). In `rake`, the lower string bends while the upper one holds its pitch. Muted thumb strokes answer the motor. The [guitar](src/guitar.blood) models where the pick and two pickups meet the string. All the notes on one track share a small amplifier and a 101 ms tape echo.

For a crash cymbal, use `put` with MIDI 60 as the reference size. Lower notes give the impression of a larger plate. The gate controls when the drummer catches it by hand. Listen for the short choke just before the cab answers in [Tag](https://bloodtracks.thedarkchef.workers.dev/#tag).

The 28 [patches](src/score.blood) include [Stomp, Slack and Jingle](src/floor.blood), [Crash](src/crash.blood), [Kick, Snare, Clap, Hat, Shaker, Tom and Sub](src/kit.blood), [Bass, Clav, Brass, Piano, Organ, Tine, Bell, Pluck, Motor, DoubleBass and CarHorn](src/keys.blood), [Guitar](src/guitar.blood), [Tenor](src/tenor.blood), [Lead and Choir](src/voice.blood), and [Speech and Gang](src/sampler.blood).

The `.Motor` patch uses the note frequency as the peak firing rate of eight cylinders. Each pulse excites a pair of resonant filters. Notes shorter than 450 ms cough and die. Longer notes open the throttle and coast back down. The separate `.CarHorn` patch pairs two diaphragms with a small delay between attacks.

The `.DoubleBass` patch models a plucked string, two body resonances and the knock against the fingerboard. A gate below 84 ms gives a muted slap. Listen to Stomp, Snare and Bass together to hear how the offbeats shift from shuffle to straight eighths.

## Write a vocal part

Use `.Speech` for the caller or `.Gang` for four parts with small timing, tuning and octave differences. The caller uses Quoll. The four crowd parts alternate Civet and Phascogale. These are three timbres from the same recorded singer. In [diction.blood](src/diction.blood), `part` pairs a caption with its pronunciation. `fuse` joins syllables and `then` joins words with an optional breath. `automatic(gear, gear)` fits four, six, then eight syllables into the same three beats, leaving the fourth beat to the crowd. `crank` runs the first two syllables of the title as many times as the score asks before releasing the final vowel. The [score](src/brackaday.blood) gives each verse its own rhythm. In `count_off`, the crowd gets to three before the caller. In `under_the_hood`, the mechanic answers three questions. `odometer(3)` and `standstill(3)` generate the repeated syllables in the salesman's two speed claims.

```blood
let lane = s.track("Answer", .Gang, 0.56, -0.14, 0.34)
let call = part("Brack","b r + ae k").fuse(part("a","ax"))
let reply = call.fuse(part("day","d + ey")).shout()
s.chant(lane, 16.0, reply, 53, "952", "314", 1.08)
```

`chant(lane, beat, word, key, shape, rhythm, gain)` puts the first vowel on the requested sixteenth. The opening consonants start a little earlier. Each rhythm digit counts sixteenths to the next vowel or to the end of the phrase, including the intervening consonants. The example lands its three vowels at steps 16, 19 and 20, with MIDI pitches 57, 53 and 50. It finishes at step 24.

`say(lane, step, word, length, level, key, shape, spans)` starts the entire utterance at the given step. The step and total length are in sixteenths. Use lowercase ARPAbet phones separated by spaces. A plus marks primary stress, a tilde adds a lighter accent, and `SP` marks a breath. A caret before a vowel adds a brief rockabilly hiccup near its release. Try `part("Voom","v + ^ uw m").ask()` or listen for the second question in [Static](https://bloodtracks.thedarkchef.workers.dev/#static). Each pitch digit gives a semitone offset from the MIDI key, with 5 as zero. In `say`, each duration digit is a relative weight for one vowel after consonants get their share. Omit the last two arguments for automatic phrasing. Run `./build/bloodtracks dictionary` to inspect all generated readings.

Listen to the four singers on Crowd in [Gears](https://bloodtracks.thedarkchef.workers.dev/#gears). The first singer supplies a short burst of air on the P. The other three join within 17 ms. The vowel in “Push!” stretches towards “oo” as the crowd shouts over the motor.

The optional last argument to `chant` and `say` is the [delivery](src/delivery.blood). Use `.Plain` for the default voice, `.Belt` for a rougher attack and `.Soft` for a breathy finish. These shape the vowels inside the existing cue. Timing and captions stay the same. Compare the opening boast with the two questions in Static.

### Voicebank

A diphone contains the end of one sound and the beginning of its neighbour. [The Blood sampler](src/sampler.blood) picks a pitch layer, decodes IMA ADPCM at 24 kHz and joins recordings inside each phoneme. The packer ranks alternative takes by how steadily the singer holds a vowel through each transition. On a sustained note the sampler slides one recording against the other until the waves line up, then stretches the vowel to its written length. Pitch bends follow the neighbouring notes and reset after a breath. The sampler compensates for the recorded pitch on each side of a join so the vowel settles on the written note after a scoop. Voiced consonants carry some of the pitch between adjacent vowels. The [vowel shaper](src/formants.blood) tracks individual pulses in both the caller and the crowd. Reshaping each pulse before changing playback speed keeps more of the original vowel sound on high and low notes. This uses the existing recordings in the browser.

An exhale can supply the tail of a final vowel when the corpus has no direct transition into silence. The three files in `assets/` cover 192 distinct transitions across seven pitch layers. Quoll has A2 and E3, Civet has A2, E3 and A3, and Phascogale has E3 and A3. Each timbre carries only the vocabulary it uses. The full set of phrase recordings is never needed. Some missing transitions use a neighbouring vowel or two halves of other recordings.

Changing timing, pitch or word order within a part usually needs only a normal rebuild. Adding transitions or moving words to a different timbre may require the source recordings. To repack, obtain the [pinned CC BY 4.0 corpus](https://huggingface.co/datasets/wik-wav/lem-singing-corpus/tree/b0abb62885d662d718af017afff75cea94f4fff8/utau). Keep the two original Parquet files and `metadata/{train,validation}.jsonl` under the same `utau` directory. The full data is needed only on the build machine.

```sh
python3 -m pip install numpy scipy pyarrow
export BLOODTRACKS_CORPUS=/path/to/utau
./tools/build.sh
```

With this variable set, a build repacks when a required transition is absent. To shrink the bank to the exact current vocabulary, run `python3 tools/voices.py --source "$BLOODTRACKS_CORPUS"` after compiling the native renderer, then rebuild. An ordinary checkout ships with all seven layers ready to use.

## Rendering

[The studio](src/studio.blood) renders each lane to a dry mono stem, mixes selected stems into stereo and encodes WAV. The native CLI and [WebAssembly exports](src/browser.blood) call those same functions. [Display math](src/viewer.blood) also runs in Blood. The browser host handles DOM, canvas, worker messages, the Web Audio clock, audio output and file downloads. It receives a read-only JSON snapshot in memory to label the timeline. The displayed source files are build outputs for reading.

The worker renders each take once before playback. A full-length mono track costs four bytes per frame. A loop uses only its recorded duration. This score uses about 146 MB for fourteen dry tracks, plus the full stereo mix, effect and playback buffers. Up to 24 tracks are supported. Very long scores can still exhaust a phone's memory. The `warmth` field ranges from zero to one and controls the mixer's low-mid emphasis and high-frequency roll-off.

## Verify and publish

With Node.js, run `node tools/verify.mjs build/mix.wav` after rendering the native file. This checks the import-free Wasm module, signal bounds, repeatability, mute and solo masks, and PCM agreement. The optional `node tools/player.cjs http://127.0.0.1:8776/ build/mix.wav` test uses Playwright and Chromium with the local server running. Set `CHROMIUM` to use a system browser executable. Run `./tools/test-live.sh` with the same server to build an alternate score in a temporary directory, simulate a broken release, then verify two swaps in one tab. It checks the audio clock, track remapping, bank reuse and paused playback.

Run `node tools/recovery.cjs` with the local server running to test lost audio connections, foreground recovery, blocked resumes, intentional mute and a silent solo passage. Use `WEBKIT=1 node tools/recovery.cjs` for Playwright WebKit.

The [Cloudflare configuration](wrangler.toml) publishes `dist/` as Workers Static Assets. After a successful build, deploy with `wrangler deploy` under your own Cloudflare account. Keep rendered mixes, the original corpus, build outputs and credentials out of Git. Commit the small voice layers alongside any score that needs new transitions.

## Credits

Voice recordings by [wik_wav](https://huggingface.co/datasets/wik-wav/lem-singing-corpus) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The original English phonemes were selected, trimmed, filtered, resampled, levelled, spliced where needed and compressed. See [voicebank attribution](licenses/Voicebank.txt).

The code-first workflow follows Bloodshot. The browser build follows the client-rendered Jaffa 1944 project. Oscillators, filters, envelopes and parts of the drum and sub voices adapt [Retake's DSP](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/engine/dsp.blood) and [modern instruments](https://github.com/nodetool-ai/retake/blob/b1cf7ec2b1d2bcc5b1b25b030e49674bb1c59c5d/instruments/modern.blood), © 2026 nodetool-ai, under the [MIT license](licenses/Retake.txt). The typography follows the Blood site. [Anton](licenses/Anton.txt) and [OpenMono](licenses/OpenMono.txt) ship under the SIL Open Font License.
