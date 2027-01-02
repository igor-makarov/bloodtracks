"""Add local streaming adapters to a temporary copy of the verified dependency."""

from pathlib import Path
import os, re, shutil, subprocess, sys

work = Path(sys.argv[1])
cache = Path(os.environ.get("BLOOD_CACHE_DIR", Path.home() / ".cache/blood"))
packages = Path(os.environ.get("BLOOD_PKG_CACHE", cache / "v1/pkgs"))
lock = Path("package.lock").read_text()
digest = re.search(r'name: "sounds"[^}]+hash: "blake3:([a-f0-9]+)"', lock)[1]
# These state fields are reviewed against this specific version. A silent
# change in a private struct could otherwise cause drift only after a seek.
if digest != "6195dac6dd17fff03fd083b7daab25aba70407ee4b7cdb191689c91abc2f3d1f":
    raise RuntimeError("Review the streaming adapter against the new sounds package")
dest = work / "pkg/sounds"
if dest.exists():
    shutil.rmtree(dest)
shutil.copytree(packages / digest, dest)
for f in [work / "engine/package.blood", work / "web/brackaday/package.blood"]:
    f.write_text(
        re.sub(
            r'Dep \{ name: "sounds", source: .*',
            'Dep { name: "sounds" }',
            f.read_text(),
        )
    )
w = work / "workspace.blood"
w.write_text(w.read_text().replace('"engine",', '"pkg/sounds", "engine",'))
(work / "package.lock").write_text("Lock { deps: [] }\n")
subprocess.run([sys.executable, "tools/sound/state.py", dest], check=True)
shutil.copyfile("tools/sound/player.blood", dest / "synth/bt_player.blood")
shutil.copyfile("tools/sound/catalog.blood", work / "engine/catalog.blood")
