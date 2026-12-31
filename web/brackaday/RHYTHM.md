# Brackaday! • Take 19

[Play from the sales pitch](https://bloodtracks.thedarkchef.workers.dev/studio/#chrome) or jump to [the three bad gears](https://bloodtracks.thedarkchef.workers.dev/studio/#gears). Press Play. For the rhythm section alone, solo Bass, Stomp, Snare and Hi-hat, then bring in Guitar and Piano.

The car salesman has two minutes to sell a car that won't start. The band believes him a little less each time he opens his mouth.

## Listen for the joke

- **0:07 · Chrome** — Twelve bars in D. The bass walks in quarters. Kick and bass land together on one and three, then the bassist slaps the fingerboard. The snare and short guitar chords answer on two and four.
- **0:27 · Rally** — The salesman revs. The band cuts out under the two sputters except for the kick and bass hitting each vowel with the starter. Beat four is open.
- **0:40 · Hood** — The mechanic gets a short stab, then two, then three. That's a rehearsal for the breakdown.
- **0:53 · Chase** — A studio spinet and a tenor sax take turns imagining the car in motion. Only the snare and motor accompany the two short sax honks.
- **1:20 · Push** — This time the sax responds to the failed starts. The full rhythm section comes back under the stuttering sales jingle.
- **1:33 · Gears** — The band repeats the one, two, three pattern from the mechanic’s questions. The salesman stalls on longer and longer words. The snare and the crowd take the last beat of each bar. Then the motor gets a bar to itself.
- **1:40 · All lines** — The band plays straight through the two boasts. The salesman loses control of his own jingle. Listen to what he calls for at the end.

## What changed

[Take 15](https://github.com/igor-makarov/bloodtracks/tree/47b5ae987f32f4b1ab98b381fb1e92048a8bb068) moved the offbeat between 62% and 51.5% of a beat. The bass added pickups while the snare kept announcing the next four bars. I could hear the parts, but it was hard to settle into the same step through a whole verse.

In the [score](brackaday.blood), the band shares a 58% offbeat. At 144 BPM the two halves last about 242 and 175 ms. The kick and the plucked note share an onset. In ordinary bars the snare lands about 3 ms after the beat. The main fill is reserved for the run into a section. The mechanical interruptions have their own timing. In particular, the two knocks in the first two refrains follow the vowel onsets seven and ten sixteenths into the bar.

[Solo the kit](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=kit#chrome) to hear the percussion introduced in Take 17. A 20-wire snare carries the backbeat. The handclap part is gone. Listen for the different attacks of the felt beater and wooden stick, the wires stirring underneath the bottom head, and the hi-hat opening before the end of a phrase. The [instrument models](../../engine/ACOUSTICS.md) run in Blood on the listener's device.

Take 17 keeps the timing and all nine non-percussion parts from Take 16. The earlier upright piano generated damped partials for a group of slightly mismatched strings per key. The upright bass gets a more distinct fingerboard impact and less pitch bend. Blood fits the recorded syllables to the score at playback.

[Solo the piano in Chase](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=piano#chase). Take 19 keeps the grace notes, staggered chords and descending slide from Take 18. Each now strikes the [acoustic spinet](../../engine/SPINET.md). The worn felt gives the accented notes a harder attack, and the upper strings keep ringing briefly when the hand comes off the keys.

[Solo the guitar at Rally](https://bloodtracks.thedarkchef.workers.dev/studio/?solo=guitar#rally). Take 18 changes only the guitar sound. Both single coils feed one [twin-twelve amp](../../engine/ELECTRIC.md). The bent double stops drive the output valves together. Listen for the spring decay after each chord and the muted strokes that follow. All twelve other stems match Take 17 sample for sample.

## How takes 15 and 16 were compared

I rendered variants of this score and auditioned excerpts of the contenders. The trials included four grooves at five tempos, 72 combinations of kit settings and tempo, 81 ways to divide the work between bass, piano and guitar over three chord maps, and 54 variations on the stops, lilt and tempo. I compared 40 keyboard and bass trials and another 27 piano variants in WebAssembly. I checked 27 mixes in mono and through a narrow frequency range.

The straight eighths pushed the salesman along too quickly. The heavy triplet version kept answering him before the crowd could. The compromise has a little bounce in the eighths and a very square backbeat. I kept a drier mix with more bass and less brass. A louder snare could also make the beats stand out, but it obscured some consonants.

## Comparing takes 15–17 on small speakers

How much louder is the start of each backbeat than the instant before it? Here are the results for the complete mixes, including the vocals.

| Measurement | Take 15 | Take 16 | Take 17 |
| --- | ---: | ---: | ---: |
| Median change on two and four, full bandwidth | +5.98 dB | +7.63 dB | +7.88 dB |
| Median change after filtering | +3.43 dB | +7.98 dB | +8.05 dB |
| Filtered backbeats rising more than 1.5 dB | 59 of 88 | 88 of 88 | 88 of 88 |

To repeat the check, render each version with all lanes on. Average left and right, then average consecutive pairs of samples to get 24 kHz. For the filtered version use a third-order Butterworth bandpass at 285–5,800 Hz in a single forward pass. Compare the mean square of the 80 ms starting on the beat with the preceding 80 ms using 10 log₁₀ of the ratio. Take the median over beats two and four of these zero-based bars, including both ends of each range.

- 4–14, 18–22, 28–34 and 36–39
- 44–47, 50–54 and 60–67

These are the sections with a sustained groove. I left out intentional stops and the exposed vocal breaks. The filter is a listening proxy. It cannot predict a particular phone speaker or tell you whether the joke is funny.

## Sources that shaped the arrangement

- [Earl Palmer, as told to Tony Scherman](https://tonyscherman.substack.com/p/what-was-rock-and-roll-to-me-from) describes adapting to the pianist's right hand. That suggested testing a shared subdivision across the band.
- [D.J. Fontana in Modern Drummer](https://www.moderndrummer.com/2018/06/elvis-presleys-d-j-fontana/) describes supporting the stage action with occasional accents. Here the gears are the stage action.
- [David Lee Joyner for the Library of Congress](https://www.loc.gov/static/programs/national-recording-preservation-board/documents/RockAroundTheClock.pdf) describes the interaction of slap bass and drum accents on an early rock record. I split the plucked note from the slap.
- [Mike Stoller in Goldmine](https://www.goldminemag.com/artist-news/five-minutes-with-mike-stoller/) discusses writing comic roles for different singers. The car gets a role here too.
- [Frühauf, Kopiez and Platz](https://journals.sagepub.com/doi/10.1177/1029864913486793) tested timing shifts in a simple rock beat. [Witek and colleagues](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0094446) studied syncopation and the desire to move. I kept the basic pulse predictable and put the surprises in the replies.
- [Gabriel Weinreich on coupled piano strings](https://www.speech.kth.se/music/5_lectures/weinreic/motion.html) and [Alberto Torin on snare acoustics](https://www.albertotorin.it/snare.html) informed the instrument changes. The patches use small synthesis approximations suitable for the browser.
