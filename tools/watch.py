"""Build after each saved source change. Run a static HTTP server separately."""
import os
from pathlib import Path
import subprocess
import time

os.chdir(Path(__file__).resolve().parents[1])
def inputs():
    paths = [Path('workspace.blood'), Path('package.lock'), *Path('engine').rglob('*.blood'),
             *Path('web').rglob('*.blood'), *Path('web/brackaday/assets').glob('*.btv'),
             Path('web/brackaday/roadster.svg'), Path('examples/profiles/comparison.blood'),
             Path('tools/build.sh'), Path('tools/prepare-realtime.mjs'), Path('tools/prepare-tempos.mjs'), Path('tools/prepare-seeks.mjs'), Path('tools/prepare-strikes.mjs'), Path('tools/build-comparison.sh'), Path('tools/release.py')]
    paths += [p for p in Path('web').iterdir() if p.is_file()]
    return sorted((str(p),p.stat().st_mtime_ns) for p in paths if p.exists())

previous = None
try:
    while True:
        current = inputs()
        if current != previous:
            previous = current
            result = subprocess.run(['bash','tools/build.sh'])
            if result.returncode:
                print('Build failed. Keeping the last published revision.',flush=True)
        time.sleep(0.75)
except KeyboardInterrupt:
    pass
