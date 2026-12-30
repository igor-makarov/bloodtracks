"""Publish an atomic revision marker after a successful local build."""
from hashlib import sha256
from pathlib import Path
import json

dist = Path('dist')
# This is a read-only copy of the code for display. No score parser lives in JS.
sources = {p.stem:p.read_text() for p in sorted(Path('src').glob('*.blood'))}
(dist/'sources.json').write_text(json.dumps(sources,ensure_ascii=False,separators=(',',':')))
files = ['engine.wasm','a2.btv','e3.btv','a3.btv','sources.json']
release = {name:sha256((dist/name).read_bytes()).hexdigest() for name in files}
release['id'] = sha256(''.join(release.values()).encode()).hexdigest()
marker = dist/'release.tmp'
marker.write_text(json.dumps(release)+'\n')
marker.replace(dist/'release.json')
print('Published local revision',release['id'][:12])
