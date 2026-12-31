"""Offline DiffSinger instruments for the Blood casting list. CPU inference only."""
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from scipy.ndimage import gaussian_filter1d
from scipy.signal import resample_poly

from voices import VOWELS, RATE

ort.disable_telemetry_events()
FPS = 44100 / 512


def session(file):
    cfg = ort.SessionOptions()
    cfg.intra_op_num_threads = 3
    cfg.inter_op_num_threads = 1
    cfg.enable_cpu_mem_arena = False
    cfg.add_session_config_entry('session.intra_op.allow_spinning', '0')
    return ort.InferenceSession(str(file), cfg, providers=['CPUExecutionProvider'])


def embedding(file):
    return np.fromfile(file, dtype='float32').reshape(1, 1, -1)


def symbols(path, names, english):
    lexicon = json.loads(path.read_text())
    tokens, languages = [], []
    for name in names:
        symbol = 'en/'+name if 'en/'+name in lexicon else name
        tokens.append(lexicon[symbol])
        languages.append(english if symbol.startswith('en/') else 0)
    return dict(tokens=np.array([tokens], 'int64'), languages=np.array([languages], 'int64'))


def timing(cue, predicted=None):
    # Preserve the vowel grid. Fit the predicted consonant-to-vowel ratios
    # into each interval, taking special care with short pickup syllables.
    lengths = np.diff([0, *cue.stops])/RATE
    if predicted is not None:
        vowels = [i for i, p in enumerate(cue.phones) if p in VOWELS]
        for i, j in zip([0, *vowels], [*vowels, len(lengths)]):
            if i == j:
                continue
            group = lengths[i:j]
            weights = np.maximum(.9, predicted[i:j])
            group += .45*(weights/weights.sum()*group.sum()-group)

    inhale = cue.delivery >= 3
    before = [-.39, -.20] if inhale else [-.19]
    names = ['SP'] + (['AP'] if inhale else []) + cue.phones + ['SP']
    edges = np.r_[before, 0, np.cumsum(lengths), cue.gate/RATE+.19]
    frames = np.rint(edges*FPS).astype('int64')
    # Quantization can round two adjacent stops to one frame.
    for i in range(1, len(frames)):
        frames[i] = max(frames[i], frames[i-1]+1)
    durations = np.diff(frames)[None]
    seconds = (np.arange(durations.sum())+frames[0]+.5)/FPS
    midi = np.interp(seconds*200, np.arange(len(cue.curve)), cue.curve)/100
    return names, durations, seconds, midi


def crop(wave, cue, offset):
    pad = round((.224 if cue.delivery >= 3 else .025)*RATE)
    start = round(-offset*RATE)-pad
    count = pad+cue.gate+round(.07*RATE)
    pcm = resample_poly(wave.ravel(), 80, 147)
    if start < 0 or len(pcm) < start+count:
        raise ValueError('Missing release in '+cue.label)
    return pad, pcm[start:start+count]


def master(x):
    # Gentle levelling between singers. Do not normalize silence or breaths.
    rms = np.sqrt(gaussian_filter1d(x*x, 384))
    active = np.percentile(rms, 79)
    if not np.isfinite(x).all() or active < .001:
        raise ValueError('Silent or non-finite recording')
    y = x*(.151/active)**.86*((active+.032)/(.032+rms))**.28
    y = np.tanh(y*1.12)*.93
    return np.rint(y*32767).astype('int16')


class Alex:
    def __init__(self, folder, answer):
        self.root = folder
        self.answer = answer
        self.acoustic = session(folder/'dsmain/Acoustic.onnx')
        self.vocoder = session(folder/'dsvocoder/tgm_hifigan_v107.onnx')
        self.linguistic = session(folder/'dsdur/linguistic.onnx')
        self.duration = session(folder/'dsdur/dur.onnx')
        self.colours = {f.stem: embedding(f) for f in (folder/'dsmain').glob('*.emb')}

    def align(self, cue, colour):
        # One group per note. The initial group precedes the first vowel.
        positions, pitches = np.array(cue.marks).T
        indices = [1+i for i, p in enumerate(cue.phones) if p in VOWELS]
        divisions = np.diff([0, *indices, len(cue.phones)+1])
        boundaries = np.r_[positions[0]-.35*RATE, positions, cue.gate]
        budgets = np.diff(np.rint(boundaries*FPS/RATE)).astype('int64')
        notes = np.rint(np.r_[pitches[0], pitches]/100).astype('int64')
        inputs = symbols(self.root/'dsdur/phonemes.json', ['SP', *cue.phones], 1)
        latent, mask = self.linguistic.run(None, dict(**inputs, word_div=divisions[None],
                                                     word_dur=budgets[None]))
        voice = embedding(self.root/'dsdur'/(colour+'.emb'))
        ratios, = self.duration.run(None, dict(encoder_out=latent, x_masks=mask,
            ph_midi=np.repeat(notes, divisions)[None],
            spk_embed=np.tile(voice, (1, len(cue.phones)+1, 1))))
        return ratios.ravel()[1:]

    def sing(self, cue):
        style = cue.delivery % 3
        colour = 'Allen' if self.answer else ('Awaken' if style == 2 else 'Bloodlust')
        names, durations, seconds, midi = timing(cue, self.align(cue, colour))
        accents = np.zeros_like(seconds)
        strength = .1
        notes = iter(cue.marks)
        for phone in cue.sounds.split():
            if phone == '+':
                strength = 1.
            elif phone == '~':
                strength = .61
            elif phone in VOWELS:
                onset, _ = next(notes)
                accents += strength*np.exp(-((seconds-onset/RATE-.049)/.10)**2)
                strength = .1

        if self.answer:
            other, base = 'Dirt', .71
        elif style == 2:
            other, base = 'Dirt', .63
        else:
            other, base = 'Electric', (.94 if style == 1 else .59)
        amount = base+.11*(2*accents-.65+(midi-midi.mean())/7)
        amount = np.clip(amount, 0, 1).astype('float32')[None, :, None]
        voice = amount*self.colours[colour]+(1-amount)*self.colours[other]
        f0 = 440*np.exp2((midi[None].astype('float32')-69)/12)
        inputs = symbols(self.root/'dsmain/phonemes.json', names, 1)
        mel, = self.acoustic.run(None, dict(**inputs, durations=durations, f0=f0,
            gender=np.zeros_like(f0), velocity=np.ones_like(f0), spk_embed=voice,
            depth=np.array(.44, 'float32'), steps=np.array(28, 'int64')))
        wave, = self.vocoder.run(None, dict(mel=mel, f0=f0))
        return crop(wave, cue, seconds[0]-.5/FPS)


class Chiaki:
    def __init__(self, folder):
        self.root = folder
        self.linguistic = session(folder/'files/linguistic-variance.onnx')
        self.variance = session(folder/'files/variance.onnx')
        self.acoustic = session(folder/'files/acoustic.onnx')
        self.vocoder = session(folder/'dsvocoder/chiaki_vocoder_2026.12.2.onnx')
        self.ac_voice = embedding(folder/'embeds/chiaki.emb')
        self.var_voice = embedding(folder/'dsvariance/embeds/chiaki.emb')

    def sing(self, cue):
        names, durations, seconds, midi = timing(cue)
        count = len(seconds)
        # The upper response doubles the written crowd part in the octave.
        pitch = (midi+12).astype('float32')[None]
        inputs = symbols(self.root/'files/phonemes-variance.json', names, 3)
        latent, _ = self.linguistic.run(None, dict(**inputs, ph_dur=durations))
        zero = np.zeros_like(pitch)
        breath, tension = self.variance.run(None, dict(encoder_out=latent, ph_dur=durations,
            pitch=pitch, breathiness=zero, tension=zero, retake=np.ones((1, count, 2), bool),
            spk_embed=np.tile(self.var_voice, (1, count, 1)), steps=np.array(36, 'int64')))
        f0 = 440*np.exp2((pitch-69)/12)
        inputs = symbols(self.root/'files/phonemes.json', names, 3)
        mel, = self.acoustic.run(None, dict(**inputs, durations=durations, f0=f0,
            breathiness=breath, tension=tension+.37, gender=zero, velocity=zero+1.,
            spk_embed=np.tile(self.ac_voice, (1, count, 1)),
            depth=np.array(.28, 'float32'), steps=np.array(24, 'int64')))
        wave, = self.vocoder.run(None, dict(mel=mel, f0=f0))
        return crop(wave, cue, seconds[0]-.5/FPS)


def singer(source: Path, role):
    if role == 2:
        return Chiaki(source/'Chiaki')
    return Alex(source/'Alex_Floarea_DS_v108', answer=(role == 1))
