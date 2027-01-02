"""Publish an atomic revision marker after a successful local build."""
from hashlib import sha256
from html import escape
from pathlib import Path
import gzip
import json
import os
import subprocess

dist = Path('dist')
# Both URLs work on a fresh visit. In-page navigation keeps the audio graph alive.
home = Path('web/index.html').read_text()
studio = Path('web/studio.html').read_text()
(dist/'studio').mkdir(exist_ok=True)
(dist/'realtime').mkdir(exist_ok=True)

# Production delivers one self-contained player with the HTML. In particular,
# a cached module from another deployment cannot break the import graph.
# Source-only local builds can still run without installing npm packages.
bundler = Path('node_modules/.bin/esbuild')
if bundler.exists() or os.environ.get('BLOODTRACKS_BUNDLE') == '1':
    code = subprocess.check_output([str(bundler), 'web/player.mjs', '--bundle',
                                    '--format=esm', '--minify', '--target=es2022'], text=True)
    home = ''.join(line for line in home.splitlines(True) if not line.startswith('<link rel="modulepreload"'))
    home = home.replace('<script type="module" src="/player.mjs"></script>',
                        '<script type="module">' + code + '</script>')


def with_manifest(html, manifest):
    data = json.dumps(manifest, separators=(',', ':')).replace('<', r'\u003c')
    return html.replace('<!-- initial release -->', '<script type="application/json" id="initial-release">' + data + '</script>')


def with_preview(template, *args):
    score = json.loads(subprocess.check_output(['node', 'tools/preview.mjs', *args]))
    names, waves = [], []
    for row in score['rows']:
        attrs = f'data-preview style="--color:{row["color"]}"'
        names.append(f'<div {attrs}>{escape(row["name"])}</div>')
        waves.append(f'<svg {attrs} aria-hidden="true" viewBox="-0.5 -25 {score["width"]} 50" '
                     f'preserveAspectRatio="none"><path d="{row["path"]}"/></svg>')
    minutes, seconds = divmod(score['seconds'], 60)
    meta = f'<span>{score["bpm"]} BPM</span><span>{score["beats"]}/4</span><span>{score["bars"]} bars</span>'
    return (template.replace('<!-- track names -->', ''.join(names))
            .replace('<!-- track waves -->', ''.join(waves))
            .replace('id="credit"></div>', f'id="credit">{escape(score["credit"])}</div>')
            .replace('id="title">Bloodtracks', f'id="title">{escape(score["title"])}')
            .replace('Loading score…', meta)
            .replace('id="count">Tracks', f'id="count">{len(names)} tracks')
            .replace('id="end">–:––', f'id="end">{minutes}:{seconds:02}'))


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
(dist/'_headers').write_text(Path('web/_headers').read_text())
subprocess.run(['node','tools/prepare-realtime.mjs'],check=True)
layout = json.loads((dist/'rt-score.json').read_text())
groups = layout.get('groups', [])
voice_files = [] if groups and all(g.get('catalog') for g in groups) else ['a2.btv','e3.btv','a3.btv']
files = ['engine.wasm',*voice_files,'sources.json','rt-state.bin','rt-score.json']
if any(g.get('catalog') for g in groups):
    files.append('rt-entrances.bin')
files.extend(g['responses'] for g in layout.get('groups', []) if 'responses' in g)
if not layout.get('unavailable'):
    files.append('rt-peaks.bin')
release = {name:sha256((dist/name).read_bytes()).hexdigest() for name in files}
if os.environ.get('BLOODTRACKS_BUILD_COMPARISON', '1') == '1':
    release['comparison'] = sha256(Path('build/comparison-engine.wasm').read_bytes()).hexdigest()
release['id'] = sha256(''.join(release.values()).encode()).hexdigest()
# Embed transport labels and release hashes so the first navigation can
# fetch instruments immediately without two successive manifest requests.
realtime = Path('web/realtime.html').read_text()
info = dict(release=release, score=json.loads((dist/'rt-score.json').read_text()))
labels = ''.join(
    f'<label><input type="checkbox" checked disabled><span>{escape(name)}</span></label>'
    for name in info['score'].get('tracks', [])
)
realtime = realtime.replace('<!-- instrument list -->', labels)
payload = json.dumps(info, ensure_ascii=True).replace('<', r'\u003c')
preloads = ''.join(
    f'<link rel="preload" as="fetch" crossorigin href="/{name}?v={release[name]}">\n'
    for name in ('engine.wasm', *voice_files, 'rt-state.bin')
)
preview = studio
if 'rt-peaks.bin' in release:
    preview = with_preview(studio)
    prefetch = preloads + ''.join(
        f'<link rel="preload" as="fetch" crossorigin href="/{name}?v={release[name]}">\n'
        for name in ('rt-score.json', 'rt-peaks.bin', 'sources.json', 'rt-strikes.bin', 'rt-entrances.bin') if name in release
    )
else:
    prefetch = ''
for path, page in [('index.html', 'home'), ('studio/index.html', 'studio')]:
    html = with_manifest(home, release).replace('<link rel="icon"', prefetch + '<link rel="icon"')
    html = html.replace('data-page="home"', f'data-page="{page}"')
    if page == 'studio':
        html = html.replace('<title>Bloodtracks</title>', '<title>Track viewer · Bloodtracks</title>')
    (dist/path).write_text(html.replace('<!-- studio -->', preview))

realtime = realtime.replace('<!-- initial state -->', preloads +
    '<script type="application/json" id="rt-release">'+payload+'</script>')
(dist/'realtime/index.html').write_text(realtime)
marker = dist/'release.tmp'
marker.write_text(json.dumps(release)+'\n')
marker.replace(dist/'release.json')
print('Published local revision',release['id'][:12])

if os.environ.get('BLOODTRACKS_BUILD_COMPARISON', '1') == '1':
    alternate = dist/'comparison'
    alternate.mkdir(exist_ok=True)
    module = 'build/comparison-engine.wasm'
    subprocess.run(['node','tools/prepare-realtime.mjs',module,alternate,dist],check=True)
    alt_layout = json.loads((alternate/'rt-score.json').read_text())
    if alt_layout.get('unavailable'):
        raise RuntimeError('Comparison is missing a real-time instrument')
    preview = with_preview(studio,module,alternate/'rt-peaks.bin')
    html = home.replace('<!-- studio -->',preview).replace(
        'data-page="home"', 'data-page="studio" data-variant="comparison"')
    # The page selects the initial preset. Keep ordinary navigation as a
    # fallback for browsers without live instrument switching.
    html = html.replace(' data-route', '').replace(
        '<title>Bloodtracks</title>', '<title>Blood Sound comparison · Bloodtracks</title>').replace(
        'data-original aria-current="page"', 'data-original').replace(
        'data-comparison>Blood Sound', 'data-comparison aria-current="page">Blood Sound').replace(
        'Same score, alternate instruments.',
        'Blood Sound brass, bass, tenor sax and jazz drums. Original piano, guitar, voices and car effects.')
    sources['profile'] = Path('examples/profiles/comparison.blood').read_text()
    sources['catalog'] = Path('tools/sound/catalog.blood').read_text()
    sources['player'] = Path('tools/sound/player.blood').read_text()
    (alternate/'sources.json').write_text(json.dumps(sources,ensure_ascii=False,separators=(',',':')))
    # The large upstream catalog is compressed and split into content-addressed
    # chunks. The viewer fetches it on demand. Validate each piece
    # and the complete decompressed wasm before replacing a running session.
    raw = Path('build/comparison-engine.wasm').read_bytes()
    packed = gzip.compress(raw,compresslevel=6,mtime=0)
    parts = []
    for start in range(0,len(packed),1024*1024):
        data = packed[start:start+1024*1024]
        digest = sha256(data).hexdigest()
        name = 'engine-'+digest[:24]+'.bin'
        (alternate/name).write_bytes(data)
        parts.append(dict(name=name,hash=digest))
    comparison = {name: release[name] for name in voice_files}
    alt_files = ['sources.json','rt-score.json','rt-state.bin','rt-peaks.bin']
    if any(g.get('catalog') for g in alt_layout['groups']):
        alt_files.append('rt-entrances.bin')
    alt_files.extend(g['responses'] for g in alt_layout['groups'] if 'responses' in g)
    for name in alt_files:
        comparison[name] = sha256((alternate/name).read_bytes()).hexdigest()
    links = [(p['name'],p['hash']) for p in parts]
    links += [(n,comparison[n]) for n in alt_files if n!='rt-drums.bin']
    prefetch = ''.join(f'<link rel="preload" as="fetch" crossorigin href="/comparison/{n}?v={h}">\n' for n,h in links)
    prefetch += ''.join(f'<link rel="preload" as="fetch" crossorigin href="/{n}?v={release[n]}">\n' for n in voice_files)
    html = html.replace('<link rel="icon"', prefetch + '<link rel="icon"')
    comparison['engine.wasm'] = sha256(raw).hexdigest()
    comparison['engine_parts'] = parts
    comparison['original'] = release['id']
    comparison['id'] = sha256(json.dumps(comparison,sort_keys=True).encode()).hexdigest()
    (alternate/'index.html').write_text(with_manifest(html, comparison))
    marker = alternate/'release.tmp'
    marker.write_text(json.dumps(comparison)+'\n')
    marker.replace(alternate/'release.json')
    # Don't upload obsolete catalog chunks. A tab holding the old manifest
    # can retry against the new manifest rather than load mismatched code.
    for p in alternate.glob('engine-*.bin'):
        if p.name not in {part['name'] for part in parts}: p.unlink()
    print('Published comparison',comparison['id'][:12],f'({len(packed):,} compressed bytes)')
