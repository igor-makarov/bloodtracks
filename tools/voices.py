#!/usr/bin/env python3
"""Subset licensed phoneme recordings to the diphones used by the Blood score."""
import argparse
import collections
import io
import json
from pathlib import Path
import struct
import subprocess
import wave

ROOT = Path(__file__).resolve().parents[1]
LAYERS = [('1_A2',45), ('3_E3',52), ('5_A3',57)]
VOWELS = set('aa ae ah ao aw ax ay eh er ey ih iy ow oy uh uw'.split())
CONSONANTS = set('b ch d dh dx f g hh jh k l m n ng p r s sh t th v w y z zh SP'.split())
NAMES = VOWELS | CONSONANTS
RATE = 24000
HEADER = struct.Struct('<4sIII')
ENTRY = struct.Struct('<IIIII')
STEPS = (7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,
         88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,
         544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,
         2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,
         11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767)


def encode(wave):
    """4-bit IMA ADPCM. Each entry resets both its predictor and step index."""
    data = bytearray((len(wave)+1)//2)
    pred = idx = 0
    for i, x in enumerate(wave):
        diff = int(x)-pred
        bits = 8 if diff < 0 else 0
        diff = abs(diff)
        step = STEPS[idx]
        delta = step >> 3
        for bit in (4, 2, 1):
            if diff >= step:
                diff -= step
                delta += step
                bits |= bit
            step >>= 1
        pred = min(32767, max(-32768, pred+(-delta if bits&8 else delta)))
        idx = min(88, max(0, idx+(-1,-1,-1,-1,2,4,6,8)[bits&7]))
        data[i//2] |= bits << (4*(i%2))
    return data


def code(phone):
    return int.from_bytes(phone.encode("ascii"), "little")


def key(pair):
    left, right = pair
    return code(left)*65536 + code(right)


def required():
    text = subprocess.check_output([ROOT/'build/bloodtracks', 'dictionary']).decode()
    pairs = set()
    for line in text.splitlines():
        _, _, sounds = line.split('\t')
        phones = ['SP', *(p for p in sounds.split() if p not in {'+', '~', '?', '!'}), 'SP']
        unknown = set(phones) - NAMES
        if unknown:
            raise ValueError(f"Unknown phoneme {unknown} in {line}")
        pairs.update(zip(phones, phones[1:]))
    return pairs


def index(folder):
    """Only load metadata for indexing. Select a recording before decoding audio."""
    rows = {}
    choices = collections.defaultdict(list)
    for split in ('train', 'validation'):
        lines = (folder/'metadata'/f'{split}.jsonl').read_text().splitlines()
        for i, line in enumerate(lines):
            d = json.loads(line)
            root = d['pitch_folder']
            if d['language']!='en' or root not in dict(LAYERS):
                continue
            assert d['licence']=='CC-BY-4.0' and not d['synthetic'] and d['speaker']=='Civet'
            ids = d['ph_seq'].split()
            spans = list(map(float, d['ph_dur'].split()))
            rows[split,i] = d
            t = 0
            for j, (a,b) in enumerate(zip(ids,ids[1:])):
                x,y = spans[j:j+2]
                t += x
                # Prefer steady nuclei and interior transitions over breathy releases.
                quality = min(x,0.24) + min(y,0.24)
                choices[root,a,b].append((quality,split,i,t,x,y))
    return choices,rows


def select(choices, root, pair):
    # Try the intended interval first. Only substitute a vowel if the
    # transition is missing. Preserve consonant type and place of attack.
    close = {'ax':'ah', 'ah':'aa', 'ow':'ao', 'ao':'aa', 'uh':'uw',
             'ae':'eh', 'ey':'eh', 'w':'uw', 'l':'el'}
    a,b = pair
    options = [(a,b),(close.get(a,a),b),(a,close.get(b,b)),(close.get(a,a),close.get(b,b))]
    for left,right in options:
        if choices[root,left,right]:
            return (left,right), max(choices[root,left,right])
    # Missing consonant clusters are joined across a very short closure.
    return None, None


def read_audio(folder, rows, wanted):
    import numpy as np
    import pyarrow.parquet as pq
    from scipy.signal import butter, sosfilt, resample_poly
    highpass = butter(2,65,fs=RATE,btype='highpass',output='sos')
    audio = {}
    for split in ('train','validation'):
        table = pq.ParquetFile(folder/f'{split}-00000-of-00001.parquet')
        start = 0
        for g in range(table.num_row_groups):
            end = start+table.metadata.row_group(g).num_rows
            indices = [i for s,i in wanted if s==split and start<=i<end]
            if indices:
                raw = table.read_row_group(g,columns=['audio.bytes']).to_pylist()
                for i in indices:
                    data = raw[i-start]['audio']['bytes']
                    with wave.open(io.BytesIO(data),'rb') as wav:
                        assert (wav.getnchannels(),wav.getsampwidth(),wav.getframerate())==(1,2,44100)
                        x = np.frombuffer(wav.readframes(wav.getnframes()),'<i2').astype(float)
                    assert abs(len(x)/44100-rows[split,i]['duration_s'])<0.01
                    x = sosfilt(highpass,resample_poly(x,80,147))
                    rms = np.sqrt(np.mean(x*x))
                    audio[split,i] = np.rint(32000*np.tanh(x/max(1,4.2*rms))).astype(np.int16)
            start = end
    return audio


def extract(audio, take, pair):
    _, split, i, t, x, y = take
    src = audio[split,i]
    def extent(dt, name):
        if name=='SP':
            return min(dt,0.038)
        return min(dt*0.77,0.128 if name in VOWELS else 0.094)
    pivot = round(t*RATE)
    first = max(0,pivot-round(RATE*extent(x,pair[0])))
    end = min(len(src),pivot+round(RATE*extent(y,pair[1])))
    return src[first:end],pivot-first


def generate(folder, pairs):
    import numpy as np
    choices,rows = index(folder)
    selected = {}
    wanted = set()
    for root,_ in LAYERS:
        for pair in pairs:
            actual, take = select(choices,root,pair)
            parts = [(actual,take)]
            if take is None:
                a,b = pair
                # Use the most stable available half of each phone.
                parts = []
                for j,phone in enumerate((a,b)):
                    best = max((v,p,q) for (layer,p,q),all_takes in choices.items()
                               if layer==root and (p,q)[j]==phone for v in all_takes)
                    parts.append(((best[1],best[2]),best[0]))
            if actual!=pair:
                print(root, pair, '=>', actual or 'two half phones')
            selected[root,pair] = parts
            wanted.update((take[1],take[2]) for actual,take in parts)
    audio = read_audio(folder,rows,wanted)
    for root,midi in LAYERS:
        raw = bytearray(HEADER.size+len(pairs)*ENTRY.size)
        for i,pair in enumerate(sorted(pairs,key=key)):
            parts = selected[root,pair]
            clips = [extract(audio,take,a) for a,take in parts]
            samples,pivot = clips[0]
            if len(parts)>1:
                other,edge = clips[1]
                samples = np.concatenate([samples[:pivot],other[edge:]])
                # A short fade on both sides of the artificial closure.
                for j in range(min(96,pivot,len(samples)-pivot)):
                    samples[pivot-1-j] = int(int(samples[pivot-1-j])*j/96)
                    samples[pivot+j] = int(int(samples[pivot+j])*j/96)
            ENTRY.pack_into(raw, HEADER.size+i*ENTRY.size,key(pair),len(raw),len(samples),pivot,midi)
            raw.extend(encode(samples))
        HEADER.pack_into(raw,0,b'BTV2',len(raw),midi,len(pairs))
        path = ROOT/'assets'/filename(root)
        path.parent.mkdir(exist_ok=True)
        path.with_suffix('.tmp').write_bytes(raw)
        path.with_suffix('.tmp').replace(path)


def filename(root):
    return root.split('_')[1].lower()+'.btv'


def check(pairs):
    total = 0
    for root,note in LAYERS:
        path = ROOT/'assets'/filename(root)
        data = path.read_bytes()
        tag,size,midi,count = HEADER.unpack_from(data)
        if tag!=b'BTV2' or size!=len(data) or midi!=note:
            raise ValueError(f'Invalid voicebank header in {path}')
        keys = []
        for i in range(count):
            k,offset,n,pivot,base = ENTRY.unpack_from(data, HEADER.size+i*ENTRY.size)
            if not (0<pivot<n and offset+(n+1)//2<=size and base==midi):
                raise ValueError(f'Invalid diphone in {path}')
            keys.append(k)
        if keys!=sorted(set(keys)):
            raise ValueError(f'Bad index in {path}')
        have = set(keys)
        missing = sorted(pair for pair in pairs if key(pair) not in have)
        if missing:
            raise SystemExit(f'Missing transitions {missing}. Repack with tools/voices.py --source DIR')
        total += size
    print(f'{len(pairs)} requested transitions, {len(LAYERS)} pitch layers, {total:,} bytes')


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,help='Rebuild from the original utau directory')
    args = parser.parse_args()
    pairs = required()
    if args.source:
        generate(args.source,pairs)
    check(pairs)
