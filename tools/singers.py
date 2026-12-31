#!/usr/bin/env python3
"""Check the BTV4 sample set, or make a new one from local DiffSinger instruments."""
import argparse
import collections
import dataclasses
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

from voices import encode, VOWELS, ROOT, RATE

FILES = ('a2.btv', 'e3.btv', 'a3.btv')
HEADER = struct.Struct('<4sIII')
ENTRY = struct.Struct('<8I')
MARK = struct.Struct('<II')
STYLES = ('Plain', 'Belt', 'Soft')


@dataclasses.dataclass
class Cue:
    cast: str
    label: str
    sounds: str
    key: int
    gate: int
    delivery: int
    marks: tuple
    curve: tuple
    stops: tuple

    @property
    def roles(self):
        return (0,) if self.cast == 'caller' else (1, 2)

    @property
    def phones(self):
        return [p for p in self.sounds.split() if p not in ('+', '~', '^', '?', '!')]


def casting():
    table = subprocess.check_output([ROOT/'build/bloodtracks', 'casting']).decode('utf-8')
    jobs = {}
    spellings = {}
    for row in table.splitlines():
        cast, _, _, gate, _, _, _, _, delivery, _, label, sounds, key, grid, curve, inhale, stops = row.split('\t')
        marks = tuple(tuple(map(int, m.split(':'))) for m in grid.rstrip(',').split(','))
        cue = Cue(cast, label, sounds, int(key), round(float(gate)*RATE),
                  STYLES.index(delivery.split('.')[-1])+3*(inhale == 'true'), marks,
                  tuple(map(int, curve.rstrip(',').split(','))),
                  tuple(map(int, stops.rstrip(',').split(','))))
        if spellings.setdefault(cue.key, sounds) != sounds:
            raise ValueError(f'Pronunciation key collision for {label}')
        if len(marks) != sum(p in VOWELS for p in cue.phones):
            raise ValueError(f'Vowel count mismatch in {label}')
        for role in cue.roles:
            jobs[role, cue.key, cue.delivery, cue.marks, cue.gate] = cue
    return jobs


def check(jobs, directory):
    available = set()
    count = size = 0
    for filename in FILES:
        data = (directory/filename).read_bytes()
        size += len(data)
        base = 0
        while base < len(data):
            magic, length, role, rows = HEADER.unpack_from(data, base)
            first = base+HEADER.size
            end = base+length
            payload = first+rows*ENTRY.size
            if magic != b'BTV4' or role > 2 or not rows or not payload < end <= len(data):
                raise ValueError(f'Invalid layer in {filename}')
            for idx in range(rows):
                pos = first+idx*ENTRY.size
                key, grid, n, offset, samples, pad, gate, style = ENTRY.unpack_from(data, pos)
                if not (n and samples >= 960 and pad+gate <= samples and gate and style < 6
                        and pos+grid == payload and grid+MARK.size*n == offset
                        and pos+offset+(samples+1)//2 <= end):
                    raise ValueError(f'Invalid sample in {filename} at {pos}')
                last = -1
                for j in range(n):
                    frame, pitch = MARK.unpack_from(data, payload+j*MARK.size)
                    if not last < frame < gate or pitch > 12700:
                        raise ValueError(f'Invalid note in {filename} at {pos}')
                    last = frame
                available.add((role, key, n, style))
                count += 1
                payload = pos+offset+(samples+1)//2
            if payload != end:
                raise ValueError(f'Bad layer size in {filename}')
            base = end
    missing = {cue.label for (role, *_), cue in jobs.items()
               if (role, cue.key, len(cue.marks), cue.delivery) not in available}
    if missing:
        raise ValueError('Record the new sounds or delivery settings with tools/singers.py --source. '
                         'Missing ' + ', '.join(sorted(missing)))
    print(f'{count} vocal samples, {size:,} bytes, all sung parts covered')


def layer(role, rows):
    body = bytearray()
    index = bytearray()
    for cue, pad, audio in rows:
        grid = len(rows)*ENTRY.size-len(index)+len(body)
        for mark in cue.marks:
            body.extend(MARK.pack(*mark))
        offset = grid+len(cue.marks)*MARK.size
        index.extend(ENTRY.pack(cue.key, grid, len(cue.marks), offset, len(audio),
                                pad, cue.gate, cue.delivery))
        body.extend(encode(audio))
    return HEADER.pack(b'BTV4', HEADER.size+len(index)+len(body), role, len(rows))+index+body


def record(jobs, source):
    # Only the offline build imports the inference runtime. Ordinary checkouts
    # and the website require neither a Python audio package nor model weights.
    from instrument import singer, master
    import onnxruntime as ort
    ort.disable_telemetry_events()
    ort.set_seed(6027)
    groups = [collections.defaultdict(list) for _ in FILES]
    for role in (0, 1, 2):
        parts = [jobs[k] for k in sorted(jobs) if k[0] == role]
        if not parts:
            continue
        model = singer(source, role)
        for i, cue in enumerate(parts):
            print(f'{role} {i+1}/{len(parts)} {cue.label}', flush=True)
            pad, samples = model.sing(cue)
            # Keep each download small, and keep filenames stable across live swaps.
            slot = (1 if cue.key % 3 == 0 else 0) if role == 0 else role
            groups[slot][role].append((cue, pad, master(samples)))
        del model
    with tempfile.TemporaryDirectory(dir=ROOT/'assets') as tmp:
        stage = Path(tmp)
        for filename, group in zip(FILES, groups):
            data = b''.join(layer(role, rows) for role, rows in sorted(group.items()))
            (stage/filename).write_bytes(data)
        check(jobs, stage)
        for name in FILES:
            (stage/name).replace(ROOT/'assets'/name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='directory containing the unmodified singer releases')
    args = parser.parse_args()
    try:
        jobs = casting()
        if args.source:
            record(jobs, args.source)
        else:
            check(jobs, ROOT/'assets')
    except (ValueError, FileNotFoundError, struct.error) as error:
        sys.exit(str(error))
