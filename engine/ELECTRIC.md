# A Telecaster and a department-store amp

[Hear the guitar by itself](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=guitar#rally). Press Play. On the two long chords, the lower note bends up under a steady upper note. Listen for the spring ringing in the gaps. The short, palm-muted notes come next. Reset brings back the band on the same beat.

The reference rig is a Fender Telecaster with vintage-style single coils plugged into a Sears Silvertone 1484 Twin Twelve. The Blood renderer synthesizes the performance from the score. There are no recorded guitar notes, cabinet impulse responses, neural amp weights or external effects.

## Write a part

In a score at 144 BPM, one step is about 104 ms. The slight offset between the picks below is the time the plectrum takes to cross to the next string.

```blood
let id=s.track("Guitar",.Guitar,0.60,0.38,0.11)
s.tracks[id].guitar=bloodtracks.Tele {
    pickup:.Both, pick_distance:0.114, force:0.85,
    cable_pf:395.0, tone:0.90, palm_pressure:0.76
}
s.tracks[id].amp=bloodtracks.TwinTwelve {
    volume:0.342, bass:0.61, treble:0.74, tremolo:0.42, speed:3.93,
    spring:0.71, slap:0.31, level:0.751
}
s.pick(id,0.0,57,3.81,1.07,0.92,false,3)
s.pick(id,0.061,62,3.58,0.83,0.0,false,2)
s.pick(id,4.0,50,1.86,1.0,0.0,true,4)
```

- `pick` accepts the lane, sixteenth-note position, target MIDI note, length, playing strength, starting bend in semitones below target, palm mute and string number. The last three are optional.
- Strings run from 1 (high E) to 6 (low E). Zero chooses a low fret and avoids strings picked in the preceding 26 ms where possible. An explicit string allows frets 0–21. A new pick stops an earlier note on that string. Automatic fingering still transposes notes outside the physical range for compatibility.
- `.Bridge` gives a cutting attack. `.Neck` emphasizes the lower partials. `.Both` connects both windings in parallel. Change `cable_pf` from 395 to 850 to hear the electrical resonance move down.
- The guitar's scale, pick distance from the bridge, pick thickness and next-fret clearance are in metres. Try a 0.0005 m flexible pick and a 0.0015 m stiff one. `force` is the nominal plucking force in newtons. The note's gain scales that force.
- Amp knobs are 0–1 except for `speed` in Hz and `level` after the mic. Raise `volume` for more breakup. Lower `level` to compare at a similar loudness. Set `slap`, `spring` and `tremolo` to zero to hear the dry amp. Track send feeds a separate room in the mixer.

## From pick to microphone

**Strings.** [The string solver](guitar.blood) uses the 25.5-inch scale and a .010–.046 set. It infers linear density from each open string's reference tension. A moving cantilever presses against the string until the tip clears it. Its bending stiffness scales with the cube of its thickness. Surface irregularities perturb contact while the pick is touching the string.

Each speaking length has a set of bending modes up to 13.6 kHz. For mode number n, the frequency is `n f₁ √((1 + B n²)/(1 + B))`, with `B = π² EI / (T L²)`. The low harmonics include a second polarization. Stretch from the instantaneous displacement raises tension. The next fret can push back on the string. A palm damps each mode according to how much it moves under a finite contact patch.

**Pickups.** The bridge's slant changes its distance from the saddle across the six strings. A finite magnetic aperture averages out short wavelengths. The change in flux at each pickup produces its voltage. [The electrical model](pickup.blood) solves the winding resistances and inductances, tone capacitor, volume and tone pots, cable capacitance and amplifier load together. It uses 6.6 kΩ and 3.8 H at the bridge, 7.2 kΩ and 2.4 H at the neck.

**Amp.** All strings share [one signal path](silvertone.blood). A separate tape echo repeats after 4,831 samples. A spring uses two travelling waves, dispersive all-pass sections and a filtered return at each end. The optical tremolo has different rise and fall times. The [valve stages](valves.blood) run at 96 kHz with half-band interpolation and decimation. The renderer solves tube current against the load at setup and interpolates the resulting curves during playback. Two 12AX7 stages surround the [passive tone network](tonestack.blood). The driver pushes a pair of 6L6-type output valves into a shared transformer load.

**Speakers.** [Two cone models](cabinet.blood) exchange pressure through one cabinet. Coil current drives each moving mass against its suspension, and motion produces a counter-voltage. The microphone combines a close cone with a quieter, delayed second cone.

## Scope and verification

This is a reduced physical emulation. The geometry and component data provide starting points. Core diameters of wound strings, fret clearance, pickup heights, the spring, driver imbalance, transformer load, cabinet dimensions, breakup bands and microphone placement are approximations. The 6CG7 phase splitter uses a reduced transfer characteristic. The electrical circuit treats the pickup selector as modern three-way wiring. The speaker parameters are for a current C12Q. No vintage unit was measured for this project.

[Regression tests](tests/electric.blood) check fret assignment, partial frequencies, contact, electrical response, bias, compression, cone motion and spring timing. The response tests use independent frequency-domain circuit solves. They check the implementation of the chosen circuits and do not establish a match to a particular physical rig.

## References

- [Fender Telecaster dimensions](https://www.fender.com/products/american-vintage-ii-1951-telecaster) and [Pure Vintage ’52 pickup data](https://intl.fender.com/products/pure-vintage-52-telecaster-pickups)
- [D’Addario EXL110 tension chart](https://www.daddario.com/en-gb/collections/guitar-strings/products/exl110-xl-nickel-wound-electric-guitar-strings-regular-light-10-46)
- [Real-Time Guitar Synthesis](https://mdphys.org/PDF/DAFx24_Guitar.pdf), [plectrum interaction](https://ieeexplore.ieee.org/document/5346502/) and [single-coil pickup measurements](https://www.dafx.de/paper-archive/2018/papers/DAFx2018_paper_39.pdf)
- [Silvertone 1484 manual and schematic, chassis 185.11040](https://www.silvertoneworld.net/amplifiers/1484/1484_schematic.html) and [catalog history](https://silvertoneworld.net/amplifiers/1484/1484.html)
- [Norman Koren’s valve equations, Table 1](https://www.normankoren.com/Audio/Tubemodspice_article.html) and [dispersion in spring reverbs](https://link.springer.com/article/10.1155/2011/646134)
- [Jensen C12Q specifications](https://www.jensentone.com/specification-sheet/17)
