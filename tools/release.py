"""Publish an atomic revision marker after a successful local build."""
from hashlib import sha256
from pathlib import Path
import json

dist = Path('dist')
# Both URLs work on a fresh visit. In-page navigation keeps the audio graph alive.
home = Path('web/index.html').read_text()
studio = Path('web/studio.html').read_text()
(dist/'studio').mkdir(exist_ok=True)
for path, page in [('index.html', 'home'), ('studio/index.html', 'studio')]:
    html = home.replace('<!-- studio -->',studio).replace('data-page="home"',f'data-page="{page}"')
    if page=='studio':
        html = html.replace('<title>Bloodtracks</title>','<title>Track viewer · Bloodtracks</title>')
    (dist/path).write_text(html)

# This is a read-only copy of the code for display. No score parser lives in JS.
sources = {}
for folder in (Path('engine'), Path('web/brackaday')):
    for p in sorted(folder.glob('*.blood')):
        if p.name == 'package.blood':
            continue
        if p.stem in sources:
            raise ValueError(f'Duplicate source filename: {p}')
        sources[p.stem] = p.read_text()
        (dist/(p.name+'.txt')).write_text(sources[p.stem])
(dist/'sources.json').write_text(json.dumps(sources,ensure_ascii=False,separators=(',',':')))
files = ['engine.wasm','a2.btv','e3.btv','a3.btv','sources.json']
release = {name:sha256((dist/name).read_bytes()).hexdigest() for name in files}
release['id'] = sha256(''.join(release.values()).encode()).hexdigest()
marker = dist/'release.tmp'
marker.write_text(json.dumps(release)+'\n')
marker.replace(dist/'release.json')
print('Published local revision',release['id'][:12])
