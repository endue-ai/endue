"""One text with the notices of everything built into the app: the Rust crates of its programs and the npm
packages in its pages. What is copied whole into it (CEF, the built-in apps' vendored code, Eris's hearing
and voice) carries its own.

  python3 -B scripts/package-cli-licenses/app.py --target aarch64-apple-darwin --out THIRD-PARTY-NOTICES.txt
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from notices import LICENSE_NAME, notices

ROOT = Path(__file__).resolve().parents[2]
PAGES = ROOT / "desktop/desk"


def npm_packages(folder):
    """The published packages `folder`'s package.json leads to, through the workspace's own."""
    found, seen, waiting = {}, set(), [folder]
    while waiting:
        here = waiting.pop().resolve()
        if here in seen:
            continue
        seen.add(here)
        manifest = json.loads((here / "package.json").read_text(encoding="utf-8"))
        if "node_modules" in here.parts:
            found[(manifest["name"], manifest["version"])] = (here, manifest)
        for name in manifest.get("dependencies", {}):
            places = (parent / "node_modules" / name for parent in (here, *here.parents))
            place = next((p for p in places if (p / "package.json").is_file()), None)
            if place is None:
                raise ValueError(f"{name} is not installed (pnpm install)")
            waiting.append(place)
    return found


def npm_notices(folder):
    index, files = [], {}
    for (name, version), (root, manifest) in sorted(npm_packages(folder).items()):
        texts = [p for p in sorted(root.iterdir()) if LICENSE_NAME.match(p.name) and p.is_file()]
        if not texts:
            raise ValueError(f"missing redistribution notice for {name} {version}")
        index.extend([f"{name} {version}  {manifest.get('license', 'see license file')}",
                      f"Source: https://www.npmjs.com/package/{name}/v/{version}"])
        for path in texts:
            data = path.read_bytes()
            dest = "licenses/" + hashlib.sha256(data).hexdigest() + ".txt"
            files[dest] = data
            index.append(f"  {path.name}: {dest}")
        index.append("")
    return index, files


def document(files, more):
    """The index of `files`, `more`'s lines after it, then each text once, under its number."""
    index = files.pop("THIRD-PARTY-NOTICES.txt").decode()
    index = index.replace("Original license texts are in licenses/.",
                          "Each license text is below, under its number.")
    index += "\n".join(more)
    # By where the index names each first.
    texts = sorted(files.items(), key=lambda item: index.index(item[0]))
    parts = []
    for number, (name, data) in enumerate(texts, 1):
        index = index.replace(name, f"[{number}]")
        parts.append(f"{'-' * 80}\n[{number}]\n\n{data.decode('utf-8', 'replace').strip()}\n")
    text = index.rstrip() + "\n\n" + "\n".join(parts)
    return text.replace("\r\n", "\n")


def app_notices(target):
    files = notices("app", target, ("desk-shell", "desk-cli"))
    index, texts = npm_notices(PAGES)
    return document(files | texts, index)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--target", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        args.out.write_bytes(app_notices(args.target).encode())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
