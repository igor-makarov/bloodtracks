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
BANK = ROOT/'web/brackaday/assets'
# Keep the existing three download slots so already open players can update.
# Bank id, MIDI root and contributor folder. Each cast only carries its own text.
COLOURS = ('Quoll', 'Civet', 'Phascogale')
PACKS = {
    'a2.btv': [('Q1_A2', 0, 45)],
    'e3.btv': [('Q3_E3', 0, 52)],
    'a3.btv': [('1_A2', 1, 45), ('3_E3', 1, 52), ('5_A3', 1, 57),
               ('P3_E3', 2, 52), ('P5_A3', 2, 57)],
}
LAYERS = [item for pack in PACKS.values() for item in pack]
VOWELS = set('aa ae ah ao aw ax ay eh er ey ih iy ow oy uh uw'.split())
CONSONANTS = set('b ch d dh dx f g hh jh k l m n ng p r s sh t th v w y z zh SP'.split())
NAMES = VOWELS | CONSONANTS
RATE = 24000
HEADER = struct.Struct('<4sIII')
ENTRY = struct.Struct('<IIIIHH')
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
    pairs = {'caller':set(), 'crowd':set()}
    for line in text.splitlines():
        role, _, sounds = line.split('\t')
        phones = ['SP', *(p for p in sounds.split() if p not in {'+', '~', '^', '?', '!'}), 'SP']
        unknown = set(phones) - NAMES
        if unknown:
            raise ValueError(f"Unknown phoneme {unknown} in {line}")
        pairs[role].update(zip(phones, phones[1:]))
    return {root:pairs['caller' if colour==0 else 'crowd'] for root,colour,_ in LAYERS}


def index(folder):
    """Index metadata first. Only decode candidates for the requested diphones."""
    rows = {}
    owners = {r:COLOURS[c] for r,c,_ in LAYERS}
    choices = collections.defaultdict(list)
    for split in ('train', 'validation'):
        lines = (folder/'metadata'/f'{split}.jsonl').read_text().splitlines()
        for i, line in enumerate(lines):
            d = json.loads(line)
            root = d['pitch_folder']
            if d['language']!='en' or root not in owners:
                continue
            assert d['licence']=='CC-BY-4.0' and not d['synthetic'] and d['speaker']==owners[root]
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
    options = [(a,b)]
    # A final sustained vowel must release to air. The longest generic
    # half may end in a rhotic glide, which turns an "ee" into an "ear".
    if b=='SP' and a in VOWELS:
        options.append((a,'exh'))
    options.extend([(close.get(a,a),b),(a,close.get(b,b)),(close.get(a,a),close.get(b,b))])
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


def pitch(samples, midi, *, tuning=False):
    """Pitch offset in cents and periodicity. Rank candidates over a wide
    pitch range. Use a longer, narrower measurement for the sampler table.
    """
    import numpy as np
    period = RATE / (440 * 2**((midi-69)/12))
    x = samples[:2400 if tuning else 1800].astype(float)
    if len(x)<period*(3.5 if tuning else 2.5):
        return 0., 0.
    x -= x.mean()
    low, high = (.89,1.12) if tuning else (.82,1.22)
    lags = np.arange(round(period*low), round(period*high)+1)
    power = np.r_[0,np.cumsum(x*x)]
    overlap = np.correlate(x,x,'full')[len(x)-1+lags]
    score = 2*overlap/np.maximum(1, power[-1]-power[lags]+power[-1-lags])
    i = np.argmax(score)
    if i==0 or i==len(lags)-1:
        return 0., 0.
    if tuning:
        return 1200*np.log2(period/lags[i]), score[i]
    # Interpolate the peak when ranking takes by pitch stability.
    curvature = 2*score[i]-score[i-1]-score[i+1]
    lag = lags[i]+0.5*(score[i+1]-score[i-1])/max(curvature,1e-9)
    return 1200*np.log2(period/lag), score[i]


def tuning(samples, phone, midi):
    """Estimate each recorded vowel's pitch in MIDI cents near its nucleus.
    Restrict the autocorrelation search to the register. Unvoiced edges and
    unreliable matches keep the recording's nominal pitch.
    """
    import numpy as np
    if phone not in VOWELS:
        return midi*100
    cents, strength = pitch(samples, midi, tuning=True)
    return midi*100 + (max(-135,min(135,round(cents))) if strength>=.52 else 0)


def transition_cost(audio, take, pair, midi):
    """Prefer stable vowels near the transition. Keep enough sound for the consonant attack."""
    import numpy as np
    samples, pivot = extract(audio,take,pair)
    loss = 0.
    for phone, half, span in zip(pair, (samples[:pivot], samples[pivot:][::-1]), take[-2:]):
        if phone in VOWELS:
            x = half[-1800:].astype(float)
            if len(x)<550:
                return float("inf")
            # Look 75 ms into the vowel from the consonant boundary.
            # Low periodicity, early fades and large bends make poor joins.
            n = int(.60*len(x))
            a, _ = pitch(x[:n],midi)
            b, _ = pitch(x[-n:],midi)
            cents, strength = pitch(x,midi)
            db = 10*np.log10(np.var(x)/(32768**2)+1e-10)
            loss += 40*max(0., .14-span) + .085*max(0., -14-db)
            loss += .0031*abs(cents) + .0041*abs(a-b) + 4*max(0., .96-strength)
        elif phone!='SP':
            loss += 15*max(0., .060-span)
    return loss


def generate(folder, inventory):
    import numpy as np
    choices,rows = index(folder)
    candidates = {}
    selected = {}
    wanted = set()
    for root,_,_ in LAYERS:
        for pair in sorted(inventory[root]):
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
            elif any(p in VOWELS for p in pair):
                options = choices[root,*actual]
                if len(options)>1:
                    candidates[root,pair] = options
                    wanted.update((t[1],t[2]) for t in options)
            if actual!=pair:
                print(root, pair, '=>', actual or 'two half phones')
            selected[root,pair] = parts
            wanted.update((take[1],take[2]) for actual,take in parts)
    audio = read_audio(folder,rows,wanted)
    packed = {}
    for root,colour,midi in LAYERS:
        pairs = inventory[root]
        raw = bytearray(HEADER.size+len(pairs)*ENTRY.size)
        for i,pair in enumerate(sorted(pairs,key=key)):
            parts = selected[root,pair]
            if (root,pair) in candidates:
                actual, default = parts[0]
                options = candidates[root,pair]
                # Use the longest candidate for a near tie.
                best = min(sorted(options,reverse=True),
                           key=lambda t: transition_cost(audio,t,pair,midi) + .055*(t!=default))
                parts = [(actual,best)]
            clips = [extract(audio,take,a) for a,take in parts]
            samples,pivot = clips[0]
            if len(parts)>1:
                other,edge = clips[1]
                samples = np.concatenate([samples[:pivot],other[edge:]])
                # A short fade on both sides of the artificial closure.
                for j in range(min(96,pivot,len(samples)-pivot)):
                    samples[pivot-1-j] = int(int(samples[pivot-1-j])*j/96)
                    samples[pivot+j] = int(int(samples[pivot+j])*j/96)
            left = tuning(samples[:pivot],pair[0],midi)
            right = tuning(samples[pivot:][::-1],pair[1],midi)
            ENTRY.pack_into(raw,HEADER.size+i*ENTRY.size,key(pair),len(raw),len(samples),pivot,left,right)
            raw.extend(encode(samples))
        HEADER.pack_into(raw,0,b'BTV3',len(raw),colour*256+midi,len(pairs))
        packed[root] = raw
    for name,layers in PACKS.items():
        path = BANK/name
        path.parent.mkdir(exist_ok=True)
        path.with_suffix('.tmp').write_bytes(b''.join(packed[r] for r,c,m in layers))
        path.with_suffix('.tmp').replace(path)


def check(inventory):
    total = 0
    for name,layers in PACKS.items():
        path = BANK/name
        data = path.read_bytes()
        start = 0
        for root,colour,note in layers:
            tag,size,voice,count = HEADER.unpack_from(data,start)
            if tag!=b'BTV3' or start+size>len(data) or voice!=colour*256+note:
                raise ValueError(f'Invalid voicebank header in {path}')
            keys = []
            for i in range(count):
                k,offset,n,pivot,left,right = ENTRY.unpack_from(data,start+HEADER.size+i*ENTRY.size)
                if not (0<pivot<n and HEADER.size+count*ENTRY.size<=offset and offset+(n+1)//2<=size
                        and max(abs(left-note*100),abs(right-note*100))<=135):
                    raise ValueError(f'Invalid diphone in {path}')
                keys.append(k)
            if keys!=sorted(set(keys)):
                raise ValueError(f'Bad index in {path}')
            have = set(keys)
            missing = sorted(pair for pair in inventory[root] if key(pair) not in have)
            if missing:
                raise SystemExit(f'Missing transitions {missing}. Repack with tools/voices.py --source DIR')
            start += size
        if start!=len(data):
            raise ValueError(f'Extra data in {path}')
        total += start
    print(f'{len(set.union(*inventory.values()))} transitions, {len(LAYERS)} pitch layers, {total:,} bytes')


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,help='Rebuild from the original utau directory')
    args = parser.parse_args()
    pairs = required()
    if args.source:
        generate(args.source,pairs)
    check(pairs)
