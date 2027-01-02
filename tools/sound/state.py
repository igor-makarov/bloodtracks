"""Generate a typed field walk for the pinned instruments, inside the local sounds build."""

from pathlib import Path
import sys, re

root = Path(sys.argv[1])
structs = {}
enums = {}
for path in sorted(root.rglob("*.blood")):
    src = re.sub(r"//[^\n]*", "", path.read_text())
    for match in re.finditer(r"\b(struct|enum) (\w+)(?:<\w+>)?\s*\{", src):
        i = match.end()
        depth = 1
        while depth and i < len(src):
            depth += (src[i] == "{") - (src[i] == "}")
            i += 1
        body = src[match.end() : i - 1]
        while "{" in body:
            body, removed = re.subn(r"\{[^{}]*\}", "", body)
            if not removed:
                raise ValueError(f"Unbalanced declaration in {path}")
        kind, name = match.groups()
        if kind == "enum":
            enums[name] = body
        else:
            structs[name] = dict(
                (a, b.replace(" ", ""))
                for a, b in re.findall(
                    r"\b(\w+):\s*(\[[^\n=]+?;\s*[\w]+\]|\w+<[^\n=]+?>+|\w+)\s*(?=[,=\n]|$)",
                    body,
                )
                if not a.startswith("std")
            )
# Preset geometry, immutable tables and processing stages that the dry
# profiles never use. The noise bank is mutable, including its RNG state.
skip = {
    "SampleRate",
    "StreamSpec",
    "HornSpec",
    "HornConfig",
    "DrumKitSpec",
    "DoubleBassSpec",
    "ArhModelTune",
    "HornV2Profile",
    "HornV2Table",
    "HarmonicSpec",
    "ArhStacTable",
    "ArhPhaseExt",
    "ParamTable",
    "DpStyleConfig",
    "DrumPieceParams",
    "HitTable",
    "HvBank",
    "DbpAuxTables",
    "CyPlateTable",
    "MrgRig",
    "GrTrace",
    "Tap",
    "BrSnare",
    "ArhIrRoom",
    "EqSpec",
    "CompSpec",
    "DriveSpec",
    "TapMode",
    "BypassMode",
    "MixLaw",
    "HornModel",
}
omit = {
    "Chain": set(structs["Chain"]) - {"eqs", "comps", "drives"},
    "DoubleBass": {"body_lut", "bode_ph", "body_ov", "res_ov"},
    "ArhVoice": {"ext_body"},
    "DrumKit": {"params", "tables", "key_buf", "ext_symp"},
}


def fields(t):
    for k, v in structs[t].items():
        if k not in omit.get(t, set()):
            yield k, v


seen = set()


def visit(t):
    if t in seen or t in skip:
        return
    seen.add(t)
    if t.startswith("["):
        visit(t[1 : t.rfind(";")])
    elif t.startswith("Vec<"):
        visit(t[4:-1])
    elif t.startswith("Slot<"):
        for k, v in fields("Slot"):
            visit(t[5:-1] if v == "F" else v)
    elif t in structs:
        for k, v in fields(t):
            visit(v)


for t in ["HornEngine", "DrumKit", "DoubleBass"]:
    visit(t)


# Emit plain Blood: no offsets, pointer images, layout or native endianness.
# The vectors are fixed by prepare(). Restore visits existing elements only.
def ident(t):
    return "bt_walk_" + re.sub("[<>]", "_", t)


def walk(x, t, n=0):
    if t in skip:
        return ""
    if t.startswith(("[", "Vec<")):
        it = "item" + str(n)
        elem = t[1 : t.rfind(";")] if t.startswith("[") else t[4:-1]
        inner = walk(it, elem, n + 1)
        loop = f"for {it} in mut {x} {{ {inner} }}" if inner else ""
        # The first (empty) pass measures the prepared geometry. Count
        # scalar runs directly instead of reading every delay sample.
        if elem in ("u8", "u16", "u32", "i32", "bool", "f32", "f64", "u64", "simd<f32,4>"):
            width = {"u64": 2, "simd<f32,4>": 4}.get(elem, 1)
            return f"if c.data.is_empty() {{ c.pos+={x}.len()*{width} }} else {{ {loop} }}"
        return loop
    if t in structs or t in enums or t.startswith("Slot<"):
        return f"{ident(t)}(mut c,mut {x})"
    if t == "simd<f32,4>":
        t = "quad"
    if t not in ("u8", "u16", "u32", "u64", "i32", "bool", "f32", "f64", "quad"):
        raise ValueError(t)
    return f"bt_{t}(mut c,mut {x})"


out = ["namespace sounds"]
for t in ("u8", "u16", "u32", "i32", "f32"):
    out.append(
        f"fn bt_{t}(mut c:BtState,mut v:{t}) {{ let x=v.to_f64();bt_f64(mut c,mut x);v=x.to_{t}() }}"
    )
for t in sorted(seen):
    if t in enums:
        variants = re.findall(r"\w+", enums[t])
        body = [
            "let code=match v { "
            + ", ".join(f".{v}=>{i}u64" for i, v in enumerate(variants))
            + " }",
            "bt_u64(mut c,mut code)",
        ]
        body += [f"if code=={i} {{ v=.{v} }}" for i, v in enumerate(variants)]
    elif t in structs or t.startswith("Slot<"):
        body = [
            walk("v." + k, t[5:-1] if v == "F" else v)
            for k, v in fields("Slot" if t.startswith("Slot<") else t)
        ]
    else:
        continue
    out.append(
        f"fn {ident(t)}(mut c:BtState,mut v:{t}) {{\n    "
        + "\n    ".join(filter(bool, body))
        + "\n}"
    )
(root / "synth" / "bt_state.blood").write_text("\n".join(out) + "\n")
