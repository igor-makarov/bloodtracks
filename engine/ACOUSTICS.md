# Percussion in Bloodtracks

[Hear the kit from the first verse](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=kit#chrome). Use the solo switches to isolate a particular instrument. Reset brings the other musicians back at the same beat.

A hit starts with the geometry, materials and a moving striker. The engine calculates the structures' natural vibrations and steps their motion at 48 kHz. The components exchange forces while they touch. Strike position, velocity, and the way the player closes the instrument all affect the waveform.

The percussion renderer runs in the same Blood code on native and WebAssembly targets. It needs no drum recordings, trained network or external numerical library. The three voice banks in Brackaday belong to the singers.

## Try it in a score

Inside `compose()`, use the lane returned by `s.track` to change the instrument. A track has one physical setup for its whole take. Use two tracks if a passage needs two tunings.

```blood
let snare = s.track("Side drum", .Slack, 0.38, 0.0, 0.09)
s.tracks[snare].drum.position = 0.35
s.tracks[snare].drum.batter_tension = 5200.0
s.tracks[snare].drum.wires = 12
s.grid(snare, 0.0, "....X..+....X...")

let hats = s.track("Hats", .Hat, 0.24, 0.25, 0.07)
s.tracks[hats].lower.edge = 0.00110
s.grid(hats, 0.0, "X.x.X.x.X.x.X.o.")

let crash = s.track("Crash", .Crash, 0.30, -0.5, 0.18)
s.tracks[crash].bronze.edge = 0.00069
s.put(crash, 0.0, 60, 6.0, 0.95)
```

- Set `wires = 0` to hear the two heads and the air without the wire bed. A larger `wire_gap` delays the first buzz and can suppress it on a ghost note.
- Radius, depth, clearance and thickness are in metres. Surface masses are kg/m² and film tensions are N/m. Strike position and washer radius are fractions of the instrument radius. A higher `damping` shortens the ring.
- A hi-hat gate over 140 ms lets the edges separate. The pedal closes during the last 26 ms of the gate. A crash is caught at the end of its gate, up to 2.4 seconds. MIDI 60 keeps its specified radius. Lower pitches select a larger cymbal within a bounded range.
- The event gain changes strike speed as well as level. Use track gain to change only the mix level. Pick a fixed `stream` for a track before adding events if it should retain the same deterministic performances when you reorder the score.

## Drumheads, air and wires

[Membrane geometry](membrane.blood) supplies the two independent film tensions, surface masses and cylinder dimensions. The bass drum in Brackaday is 22 by 14 inches. The snare is 14 inches across. The demo sets 20 wires with a nominal clearance of 30 μm and a wave speed of 38 m/s. The generic Slack patch starts with 12 wires. The same solver powers Kick, Stomp, Tom, Snare and Slack. Tom transposes the coupled mode family with the note.

The displacement of each head is a sum of circular Bessel shapes that vanish at the rim. Six angular orders use five radial shapes apiece. Each order couples both heads to a five-by-five set of rigid-wall air modes. The uniform component acts as a compression spring. The remaining air has inertia. A half-space radiation-mass approximation loads the outside of each film.

[Normal modes](modes.blood) solves the generalized eigenproblem `K u = ω² M u` using a Cholesky factorization and symmetric Jacobi rotations. Mass normalization lets one set of mode shapes project a point force in and measure motion back out. The head model retains modes below 4.8 kHz with appreciable membrane energy.

[Impact](impact.blood) advances a stick or a felt beater under a one-sided Hertz contact law. The contact force falls to zero on separation. The film's spatial gradient estimates the temporary rise in tension after a hard hit. A simplified wood ring and tip response follow the same force pulse. [Early reflections](floor.blood) use the first six image sources in a 6.3 × 7.8 × 3.12 m room, with fractional delays, microphone directivity and two-band wall losses. They apply to Stomp and Slack.

[Snare strands](wires.blood) carry two travelling velocity waves per span. Each wire can touch the bottom head at five points. The collision solver uses the projected head mobility and wire impedance to calculate the junction forces. A push launches waves along the wire and pushes the membrane in the opposite direction. Both end blocks reflect the travelling waves. The pickup includes the individual contacts' combined force and its rate of change.

## Cymbals

[Bronze](bronze.blood) describes a curved, tapered shell with a raised bell, a clamped washer and a free rim. Cubic splines describe motion along a radius. Fourier orders describe motion around the circumference. The solver integrates bending, stretching and kinetic energy with four-point Gaussian quadrature. It eliminates the in-plane coordinates by static condensation and keeps their contribution to the mass. The crash uses 32 radial spans and each hi-hat plate uses 24.

[Plate motion](crash.blood) retains the calculated normal modes up to 16.2 kHz. The free response of each damped oscillator is stepped analytically. A small coupled system solves contact with the stick and the forces at the rim.

- **Hi-hat** uses separate 14-inch top and bottom plates of different thickness. The rims have seven representative collision sites in the symmetric model. Predicted penetration produces a partially elastic rebound. Closing the pedal increases damping.
- **Crash** uses an 18-inch shell. Three sectors near the thin edge model stretching caused by large deflections. The change in height across a strip gives a quartic potential. A discrete gradient couples the low and high modes so a hard blow can produce a delayed wash. The hand choke damps the motion itself.

## Other percussion

- [Shaker and Jingle](rattle.blood) integrate gravity, hand acceleration and inelastic collisions. The shaker has 22 independent lanes of four beads exciting cylinder and air resonances. The tambourine has seven pairs of sliding discs. Each disc response comes from the shell solver with small manufacturing variations. The deterministic seed sets starting conditions.
- [Bell](chime.blood) uses shear deformation and rotary inertia in a freely suspended brass tube. The two rigid motions are discarded. The patch transposes the reference tube so the fourth bending partial is close to twice the requested pitch. A moving hammer and a damper control the attack and release.

## Accuracy and limits

These are reduced physical models. The drum shell is rigid in the air calculation. The exterior loading approximates a baffled radiator. Wire contact samples one diameter. The cymbal calculation assumes mirror symmetry and uses a few nonlinear contacts in place of a full two-dimensional nonlinear shell solve. Loss coefficients, microphone responses, and the effective contact areas are fitted or chosen by ear. Different hits have independent decays. A new hit does not alter an earlier hit's mechanical state. There is no sympathetic coupling across tracks.

A render reuses a bounded number of hit waveforms in memory for repeated combinations of velocity, articulation and strike position. These caches belong to one take and disappear on a rebuild. The entire stereo mix is ready before playback or a live handoff. The audio callback never runs an eigensolver.

Run `blood test --release` for the [physical regression tests](tests/physics.blood). The low pairs of the reference snare were fitted to 183/327 and 275/344 Hz. Agreement there measures calibration. The tests also compare a bronze shell and tube against independent spline and eigenvalue calculations. Neither test measures how closely a particular recording or drum brand was reproduced. For the full arrangement, run the native and Wasm comparison in the [project guide](../README.md#verify-and-publish).

## Research behind the models

- [Sofia Dahl's snare study, Table 1](https://www.speech.kth.se/qpsr/1997/1997_38_1_059-065.pdf) and [review of percussion gestures](https://vbn.aau.dk/ws/portalfiles/portal/65339564/Dahl_J_AST_review_submi.pdf) informed the modal targets and scale of stick contact times.
- [Stefan Bilbao on snare simulation](https://www.pure.ed.ac.uk/ws/portalfiles/portal/14078222/BILBAO_S_Time_domain_simulation_and_sound_synthesis_for_the_snare_drum.pdf) describes the interactions among air, heads and strings. [Collision modeling](https://www.pure.ed.ac.uk/ws/portalfiles/portal/17485699/dafx14_submission_56_3.pdf) informed the treatment of unilateral forces.
- [Perrin and colleagues on measured cymbal modes](https://www.ioa.org.uk/system/files/proceedings/r_perrin_gm_swallowe_sa_zietlow_tr_moore_the_normal_modes_of_cymbals.pdf) and [Nguyen and colleagues on tapered cymbals](https://perso.ensta.fr/~touze/PDF/2019_BaoCT_TaperedCymbals_JASA.pdf) informed the geometry and the effect of a thin edge.
- [Sekiguchi and Samejima's hi-hat study](https://www.jstage.jst.go.jp/article/ast/44/5/44_E2293/_pdf) compares compliant and colliding rims. [Nonlinear plate simulations](https://www.dafx.de/paper-archive/2015/DAFx-15_submission_22.pdf) discuss the energy transfer behind a crash.
- [Perry Cook's shaker work](https://soundlab.cs.princeton.edu/research/controllers/shakers/) connects collisions to resonating bodies. [William Hibbert's tubular bell measurements](https://www.hibberts.co.uk/tubular-bells/) describe the relationship between partials and perceived pitch.
- [Allen and Berkley](https://jontallen.ece.illinois.edu/uploads/537.F18/Papers/Public/Allen-PDFs/AllenBerkley79.pdf) describe the image-source method for small rooms.
