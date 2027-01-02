# Physical tenor saxophone

`.PhysicalTenor` is a self-excited, deterministic acoustic simulation, distinct from the existing `.Tenor` patch. It uses the same per-note kernel for offline stems and incremental playback (including tape loops and reconstructed seeks).

```blood
let sax = song.track("Tenor saxophone", .PhysicalTenor, 0.32, 0.0, 0.08)
song.tracks[sax].reed = ReedPhysics { natural_hz: 3200.0, damping: 0.43 }
song.put(sax, 0.0, 55, 4.0, 0.65)
song.put(sax, 4.0, 60, 4.0, 0.90)
```

Pitches are concert MIDI; gain controls breath strength, not just amplitude. The voice includes a short pressure ramp, slight attack scoop, vibrato, release, and deterministic jet turbulence. The practical modeled pitch range is approximately 82–1568 Hz (including altissimo).

## Model

- A damped spring-mass, inward-striking reed moves in response to the difference between mouth pressure and bore pressure. A collision constraint closes the reed against the mouthpiece.
- A quasi-steady Bernoulli flow law computes signed volume flow through the resulting opening. A weak turbulence term and mouth-pressure modulation perturb the jet.
- Sixteen damped resonant modes represent the acoustic input impedance of the conical bore. They are excited by jet flow and feed their summed pressure back to the reed; the periodic sound emerges from that feedback, rather than a pitched oscillator or recorded waveform.
- Pitch-dependent acoustic losses, analytic aperture radiation and broad bell/tone-hole resonances shape the radiated spectrum.
- The acoustic state runs at 96 kHz (two substeps per output sample), with a 31-tap anti-alias decimator to the engine's 48 kHz output.

The defaults are generic, not measurements of a particular instrument or recording. Parameters are normalized approximations rather than dimensional measurements of a real reed, and the modal bore is not a complete geometry-resolved tone-hole network. This is a simulation, not a sampled saxophone.

## Continuous control

For an expressive monophonic line with caller-supplied pitch and breath, keep a single `PhysicalSax` across frames. This preserves pressure and displacement through note transitions:

```blood
let sax = PhysicalSax.new(ReedPhysics {}, 42)
for i in 0..out.len() {
    out[i] = sax.sample(pitch[i], breath[i])
}
```

`sample_calibrated` optionally accepts a caller-provided `SaxRadiation`: ascending concert MIDI pitches, ten flattened modal radiation weights for each pitch, and a positive reference RMS per pitch. This replaces only the radiation response and normalization, not the acoustic feedback or excitation. `physical_sax_contour` accepts pitch and gain control points spaced 20 ms apart. No recording, score, or measured radiation profile ships with this instrument.

## Reading

- T. Smyth, [saxophone physical modeling, ASA 2013](https://musicweb.ucsd.edu/~trsmyth/pubs/asaSax2013.pdf).
- UNSW Music Acoustics, [tenor saxophone impedance measurements and methods](https://www.phys.unsw.edu.au/music/saxophone/tenor/methods.html).
