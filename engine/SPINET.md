# The studio spinet

[Play the piano alone](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=piano#chase). Press Play to start at the grace note in Chase. Listen for the repeated pairs of notes, then the high slide at 1:01.7. Reset the solos to hear how the sustain clears space for the saxophone.

The reference is the [1949 Wurlitzer acoustic spinet at Sun Studio in Memphis](https://www.worldpianonews.com/event/auction/million-dollar-quartet-piano/). The short scale, played-in hammers and slightly uneven unisons suit a small 1950s rock ’n’ roll session. The dimensions, tuning and voicing below are modeling choices. No measurements of that particular piano or recordings of it enter the renderer.

## Play a chord

```blood
let keys=s.track("Piano",.Piano,0.252,-0.390,0.104)
s.tracks[keys].piano=bloodtracks.Spinet {
    hardness:1.53, spread:4.7, dampers:0.62, level:0.77
}
s.put(keys,4.000,60,1.04,0.84)
s.put(keys,4.045,69,1.02,0.93)
s.put(keys,4.087,74,1.11,0.96)
```

The offsets roll the chord over about 9 ms at 144 BPM. The fourth argument to `put` holds the key for that many sixteenth notes. The fifth controls hammer speed up to 5.5 m/s. Try 0.35 and 1.0 on the same note. Raise `level` after synthesis to compare the softer attack at a similar loudness.

- `hardness` multiplies the force at a given felt compression. Its range is 0.45 to 2.5.
- `spread` sets the nominal deviation of the looser outer string in cents, from 0 to 12. Set it to zero for matched unisons. Each key keeps its tuning from strike to strike.
- `dampers` scales the loss when the felt lands. One gives a firm stop. Zero lifts all pads throughout the take. The top 20 keys always ring freely.
- `level` controls the virtual microphone gain. Track gain, pan and send still live on the score.

## How the sound is made

[The implementation](spinet.blood) runs in Blood on the native and browser targets. It generates no assets to download. The acoustic model covers A0 through C8 and clamps pitches outside that range to the endpoints.

**Strings and felt.** A course has one wire below MIDI 33, two up to 51 and three from 52. The speaking length runs from 1.045 m to 37 mm. Bass windings add mass while the steel core provides bending stiffness. The solver chooses tension so the stiff first mode has the intended pitch. Higher modes run progressively sharp. The hammer pushes on a 6 mm strip of the wire. Each mode moves the contact surface under the felt, which changes the next force. Compression to the power 2.5 sets the elastic term. A short relaxation memory reduces force on unloading, and the felt can separate and strike again.

**Bridge.** The contact solve runs at 96 kHz. Both half steps contribute to the 48 kHz string motion. The wires see the same hammer pulse and then evolve at slightly different frequencies. Only their summed motion loses energy to the bridge. When the strings pull together the bridge moves strongly. Opposing motion radiates less and can reappear in the tail. Independent wire losses rise with frequency. The returning damper removes energy according to each mode's motion under the pad.

**Wood and air.** A 1.24 × 0.69 m spruce panel bends more easily across the grain. Eight ribs contribute line mass and bending stiffness. The [mode solver](modes.blood) finds the panel resonances and evaluates their amplitudes at an effective bridge position. The 55 retained modes set both the load on the wires and the response to the combined forces from the keys. A broad filter represents the higher local modes. The board also excites the open treble strings. Short reflections approximate the panel, lid and floor at a close microphone.

**Limits.** The model uses a rectangular panel, one representative bridge point and a single transverse polarization. Each hammer starts against a resting course. Successive strikes add their ringing responses. Sympathetic vibration covers one return path through the undamped treble fundamentals. The key action combines short felt impacts with filtered noise. Release tails have a computational limit of 1.85 seconds after key-up. Repeated strokes can reuse the same computed string response within a take, before the key action and shared board.

## Checks and references

[Instrument tests](tests/spinet.blood) cover the scale, hammer rebound, contact duration, damper action and repeatability. A separate generalized eigensolve of the plate matrices gave the first two resonances at 53.552 and 66.565 Hz. Those values check the implementation against the specified model.

- [Chaigne and Askenfelt on finite differences and piano strings](https://doi.org/10.1121/1.408549)
- [Stulov on the hysteresis of piano hammer felt](https://www.cs.ioc.ee/~monika/Stulov.pdf)
- [Weinreich on coupled strings and mistuning](https://www.speech.kth.se/music/5_lectures/weinreic/mistuned.html)
- [Boutillon and Ege on soundboard mobility and radiation](https://perso.ensta.fr/~touze/PDF/Batwoman/BoutillonEtal_Piano_2013.pdf)
- [Bank and colleagues on attack noise and piano synthesis](https://home.mit.bme.hu/~bank/publist/jasp03.pdf)
