"""Build after each saved source change. Run a static HTTP server separately."""
import os
from pathlib import Path
import subprocess
import time

os.chdir(Path(__file__).resolve().parents[1])
def inputs():
    paths = [*Path('src').rglob('*.blood'),Path('package.blood'),*Path('assets').glob('*.btv')]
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
