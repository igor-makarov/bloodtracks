"""Add local streaming adapters to a temporary copy of the verified dependency."""

from pathlib import Path
import argparse, os, re, shutil, subprocess, sys

args = argparse.ArgumentParser(description=__doc__)
args.add_argument("work", type=Path)
args.add_argument("--library", action="store_true", help="Create a standalone workspace in an empty directory")
options = args.parse_args()
work = options.work
cache = Path(os.environ.get("BLOOD_CACHE_DIR", Path.home() / ".cache/blood"))
packages = Path(os.environ.get("BLOOD_PKG_CACHE", cache / "v1/pkgs"))
lock = Path("package.lock").read_text()
digest = re.search(r'name: "sounds"[^}]+hash: "blake3:([a-f0-9]+)"', lock)[1]
# These state fields are reviewed against this specific version. A silent
# change in a private struct could otherwise cause drift only after a seek.
if digest != "6195dac6dd17fff03fd083b7daab25aba70407ee4b7cdb191689c91abc2f3d1f":
    raise RuntimeError("Review the streaming adapter against the new sounds package")
manifests = [work / "engine/package.blood"]
if options.library:
    work.mkdir(parents=True, exist_ok=True)
    if any(work.iterdir()):
        args.error("--library requires an empty destination")
    shutil.copytree("engine", work / "engine")
    workspace = Path("workspace.blood").read_text().replace(', "web/brackaday"', "")
    (work / "workspace.blood").write_text(workspace)
else:
    manifests.append(work / "web/brackaday/package.blood")

dest = work / "pkg/sounds"
if dest.exists():
    shutil.rmtree(dest)
shutil.copytree(packages / digest, dest)
for f in manifests:
    f.write_text(
        re.sub(
            r'Dep \{ name: "sounds", source: .*',
            'Dep { name: "sounds" }',
            f.read_text(),
        )
    )
w = work / "workspace.blood"
w.write_text(w.read_text().replace('"engine"', '"pkg/sounds", "engine"'))
(work / "package.lock").write_text("Lock { deps: [] }\n")
subprocess.run([sys.executable, "tools/sound/state.py", dest], check=True)
shutil.copyfile("tools/sound/player.blood", dest / "synth/bt_player.blood")
shutil.copyfile("tools/sound/catalog.blood", work / "engine/catalog.blood")

# Derive a private schedule-aware constructor from the pinned implementation.
# Keep DrumKit.new, prepare, live triggering and the offline oracle intact.
# Only the closed schedule can prove which tables and delay lines are unused.
kit = (dest / "synth/drum/kit.blood").read_text()


def method(signature):
    start = kit.index("pub fn " + signature)
    return kit[start : kit.index("\n}", start) + 2]


def replace_once(src, before, after):
    if src.count(before) != 1:
        raise RuntimeError(f"Review scheduled drum preparation: {before}")
    return src.replace(before, after)


ctor = replace_once(
    method("DrumKit.new("),
    "pub fn DrumKit.new(spec: DrumKitSpec)",
    "priv fn bt_scheduled_kit(spec: DrumKitSpec, schedule: [DkSchedHit])",
)
ctor = replace_once(
    ctor,
    "for i in 0..params.len() { tables.push(HitTable.of(params[i].hit)) }",
    """let used = Vec.filled<bool>(DK_PIECES, false)
    for e in schedule { used[dp_piece_index(e.hit.piece).to_u64()] = true }
    let plates_needed = false
    for i in 0..params.len() {
        if used[i] {
            tables.push(HitTable.of(params[i].hit))
            // dv_trigger's measured path never touches the per-slot plate.
            if !(params[i].mode is .Measured) { plates_needed = true }
        } else { tables.push(HitTable.empty()) }
    }""",
)
ctor = replace_once(ctor, "k.prepare(rate)", "bt_prepare_kit(mut k, rate, plates_needed)")
prepare = replace_once(
    method("DrumKit.prepare("),
    "pub fn DrumKit.prepare(mut k: DrumKit, rate: SampleRate)",
    "priv fn bt_prepare_kit(mut k: DrumKit, rate: SampleRate, plates_needed: bool)",
)
prepare = replace_once(
    prepare,
    "dpl_plate_prepare(mut k.plates[i], rate)",
    "if plates_needed { dpl_plate_prepare(mut k.plates[i], rate) }",
)
(dest / "synth/bt_kit.blood").write_text(f"namespace sounds\n\n{ctor}\n\n{prepare}\n")
