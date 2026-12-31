# How Brackaday! gets its voice

[Hear the verse](https://bloodtracks.thedarkchef.workers.dev/studio/#chrome) · [Hear the hook](https://bloodtracks.thedarkchef.workers.dev/studio/#rally) · [Hear the breakdown](https://bloodtracks.thedarkchef.workers.dev/studio/#static)

Take 14 joined short fragments cut from singing exercises. It could hit a target pitch quite precisely, but the joins between the sounds of a word were audible. In Take 15 a singer performs the whole mouthful in context. The browser gets a short dry sample with an editable timing and pitch marker on every vowel. Solo Caller or Crowd to hear each part.

## Three decisions you can hear

**Leave time for the consonants.** In “Sheeza twenny-finny” the first two vowels used to take two sixteenths and one sixteenth. Now they take one and two. The stress on “twen” lands on the same beat, but there is time for the T and W to form. Try switching `122122` back to `212122` in [sales_pitch](brackaday.blood). Re-record to hear the singer articulate the revised rhythm from scratch.

**Sing into the note.** The next pitch can start to pull on the preceding syllable before the vowel arrives. [Blood](../../engine/singing.blood) models this with a short approach, overshoot, settling, a delayed vibrato on longer notes and a different release for questions. The two “Voom?” calls in Static have different endings. The second one flips register. The first four-bar sales pitch hangs on A halfway through, then resolves to D.

**Let the two sides sound different.** The salesman's lead mixes Electric and Bloodlust, with an airier sound when he loses his nerve. The low answer uses Allen and Dirt from the same Alex Floarea instrument. The high answer is CHiAKi, a second singer. They sing separately. The upper answer arrives about 11 ms later.

## What the tests caught

I tested a speech model with note durations and pitch supplied directly to the decoder. The consonants were often distinct, but the ends of long notes faded like the ends of spoken sentences. I compared six voice settings, three energy settings, four endings, two extensions and two alignment offsets across five phrases. The singing trials covered three voice blends, two timing treatments and three amounts of pitch movement across ten cues. I listened to selected takes dry and with the backing track.

For a like-for-like check, both sets included “Bracka-bracka-brackaday!” with the same seven notes and durations. I measured how much of the last 140 ms of “day” still carried an audible periodic signal. The mean was **11% across 288 Kokoro renders** and **80% across 18 Alex Floarea renders**. The quiet ending was particularly easy to hear once the drums came back in.

This was a diagnostic on one phrase. The settings were exploratory, the comparison did not involve a listening panel, and the percentages describe those trials. A more rigid pitch curve also improved a pitch-matching metric but sounded less expressive. That is why this take still bends into notes.

To repeat the tail measurement on a dry 24 kHz recording, step through the cue in 12.5 ms increments starting at 12 ms. Use 1,100-sample windows centred at those times. Keep windows above 18% of the cue's 87th-percentile RMS. Look for an autocorrelation peak above 0.37 relative to zero lag between 0.78 and 1.26 times the expected period. Count frames passing both checks in the final 140 ms and divide by all frames in that interval. Measure before adding echoes.

## Research and instruments

- [Saitou and colleagues on pitch control in singing synthesis](https://www.isca-archive.org/speechprosody_2004/saitou04_speechprosody.pdf) studied preparation, overshoot, fluctuations and vibrato. Their listening tests motivated the approach to note transitions.
- [Recognition of sung consonants](https://pubmed.ncbi.nlm.nih.gov/41114603/) examines masking and consonant duration in different acoustic conditions. The timings above came from testing this song.
- [DiffSinger](https://arxiv.org/abs/2105.02446) describes the underlying singing synthesis approach. [OpenUtau's phonemizer](https://github.com/openutau/OpenUtau/blob/master/OpenUtau.Core/DiffSinger/DiffSingerBasePhonemizer.cs) illustrates how to fit predicted phoneme durations between anchors.
- [Alex Floarea](https://github.com/AlexFloareaVT/Alex_Floarea_DS) and [CHiAKi](https://chiaki.ch/en/character/chiaki) are the two instruments used in the published sample set. See the [credits](../../licenses/Voicebank.txt) and [build instructions](../../README.md#voicebank). Kokoro was used in testing only.
