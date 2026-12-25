"""Redistribution notices for a program's locked normal and build dependencies: the CLI's, the app's."""
import hashlib
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
TARGET = "x86_64-unknown-linux-gnu"
LICENSE_NAME = re.compile(r"^(?:licen[cs]e|copyright|copying|unlicense|notice)s?(?:$|[-_.])", re.I)

# The Apache-2.0 text, as the project LICENSE has it.
APACHE = HERE.parents[1] / "LICENSE"
# objc2's MIT crates at every revision, and dispatch's by the same author: later ones name the license and
# leave its text out.
OBJC2 = (HERE / "objc2-MIT.txt", "madsmtm/objc2/blob/5237cbf081d04ef75a1f6a207b4018e7c1ae7438", "LICENSE.txt")
# Some crates omit their repository's license. The revision comes from .cargo_vcs_info.json.
# Use the Unlicense option for Boa and the Apache-2.0 option for delegate.
UPSTREAM = {
    "337a3668a0dc86dd401ea20906e782249a64a228": (HERE / "boa-Unlicense.txt", "boa-dev/boa", "LICENSE-UNLICENSE"),
    "ad8739f5e0b51d20faf7a2cce98afa5c40121438": (HERE / "boa-Unlicense.txt", "boa-dev/boa", "LICENSE-UNLICENSE"),
    "d74c030d9dc4f3cae02146d1f497ff62726ef09a": (HERE / "simd-MIT.txt", "Nugine/simd", "LICENSE"),
    "b129d4cbf4cc499eff7743365dcb0fe5d8d2e820": (HERE / "delegate-Apache-2.0.txt", "kobzol/rust-delegate", "LICENSE-APACHE"),
    "4977b1afba8802137ac93f3e2c8bf916c35f437c": (APACHE, "warp-tech/russh", "LICENSE.txt"),
    "907c732562c5732aad6c140dba958eafddc41ba0": (APACHE, "warp-tech/russh", "LICENSE.txt"),
    "3d09c20c52a542ffa327723d3a44cb1edd9b0ca4": (APACHE, "warp-tech/russh", "LICENSE-2.0.txt"),
    "efdae3142ab76a2f1524d72cff9e3dfdc5afd7ca": (HERE / "harfrust-MIT.txt", "harfbuzz/harfrust", "LICENSE"),
    "0bb77cb3448100b8f560abf796014c8b85d75e23": (HERE / "wuff-MIT.txt", "nicoburns/wuff", "LICENSE"),
    "720f62bddb7226106071d4728c292cb1df519ceb": (HERE / "qrcodegen-MIT.txt", "nayuki/QR-Code-generator",
                                                 "Readme.markdown"),
    "5237cbf081d04ef75a1f6a207b4018e7c1ae7438": OBJC2,
    "4fc083f1c6d6784577e38b0ee8dbd344481e2fd2": OBJC2,
    "e282618be4c3a3b9542957e0c8540e9588472ce8": OBJC2,
    "8d214f5477365ffcbcbb7de058c86ed9a518efb7": OBJC2,
    "b4167b582b2f75f9a1be75495c41b765344fd03c": OBJC2,
    "d7d2fa23ceaa5e6096c923b081040e5d81b3b9df": OBJC2,
    "7b1abfd750a2cacaea71d6a56ecfb83cb7de560b": OBJC2,
    "82d6c7a5b75dc0c71c3f46f87bb6c16a476f7748": OBJC2,
}


def cargo(*args):
    return subprocess.check_output(["cargo", *args], text=True)


def host():
    """This computer's target: a build script's own dependencies are for it."""
    said = subprocess.check_output(["rustc", "-vV"], text=True)
    return re.search(r"^host: (\S+)$", said, re.MULTILINE).group(1)


def revision(root):
    vcs = root / ".cargo_vcs_info.json"
    return json.loads(vcs.read_text())["git"]["sha1"] if vcs.is_file() else None


def own_licenses(package):
    root = Path(package["manifest_path"]).parent.resolve()
    declared = package["license_file"]
    paths = {p for p in root.rglob("*") if LICENSE_NAME.match(p.name) and p.is_file()}
    if declared:
        paths.add(root / declared)
    result = {}
    for path in sorted(paths):
        if not path.resolve().is_relative_to(root):
            raise ValueError(f"external license file for {package['name']}")
        data = path.read_bytes()
        if b"\0" not in data and path.suffix.lower() not in {".rs", ".js", ".toml", ".json"}:
            result[path.relative_to(root).as_posix()] = data
    return result


def top(found):
    """The files for the whole crate, not one inside it."""
    return {name: data for name, data in found.items() if "/" not in name}


def crate_licenses(package, same_revision=()):
    """The license texts of `package`; `same_revision`: the packages of its repository's revision."""
    result = own_licenses(package)
    if package["license_file"] in result or top(result):
        return result
    for donor in same_revision:
        if found := top(own_licenses(donor)):
            return result | {f"upstream {name}": data for name, data in found.items()}
    rev = revision(Path(package["manifest_path"]).parent)
    # Any of the licenses it offers does, and Apache-2.0's text names no one.
    offered = re.split(r"\s+OR\s+|/", package.get("license") or "")
    if rev in UPSTREAM and not (UPSTREAM[rev] is OBJC2 and "Apache-2.0" in offered):
        local, repo, original = UPSTREAM[rev]
        at = repo if "/blob/" in repo else f"{repo}/blob/{rev}"
        result[f"https://github.com/{at}/{original}"] = local.read_bytes()
    elif "Apache-2.0" in offered:
        result["Apache-2.0"] = APACHE.read_bytes()
    if result:
        return result
    raise ValueError(f"missing redistribution notice for {package['name']} {package['version']}"
                     f" ({package.get('license')}, revision {rev})")


def notices(what="CLI", target=TARGET, programs=("desk-cli",)):
    metadata = json.loads(cargo("metadata", "--format-version", "1", "--locked", "--filter-platform", target,
                                "--filter-platform", host()))
    tree = cargo("tree", "--locked", "--target", target, *(a for p in programs for a in ("-p", p)),
                 "--edges", "normal,build", "--prefix", "none", "--format", "{p}")
    closure = set(re.findall(r"^(\S+) v(\S+)", tree, re.MULTILINE))
    selected = [p for p in metadata["packages"] if (p["name"], p["version"]) in closure]
    if {(p["name"], p["version"]) for p in selected} != closure:
        raise ValueError(f"incomplete {what} dependency metadata")
    together = {}
    for package in selected:
        if rev := revision(Path(package["manifest_path"]).parent):
            together.setdefault(rev, []).append(package)
    index = [f"Third-party notices for the endue {what}", "", "Original license texts are in licenses/.", ""]
    files = {}
    missing = []
    for package in sorted(selected, key=lambda p: (p["name"], p["version"])):
        name, version = package["name"], package["version"]
        if package["source"] is None:
            root = Path(metadata["workspace_root"]).resolve()
            crate = Path(package["manifest_path"]).resolve().parent
            if not crate.is_relative_to(root / "crates" / "compat") and not (crate / "NOTICE").is_file():
                continue  # First-party workspace code is covered by the packaged project LICENSE.
            source = f"{crate.relative_to(root).as_posix()} in the endue source distribution"
        elif package["source"] == "registry+https://github.com/rust-lang/crates.io-index":
            source = f"https://crates.io/crates/{name}/{version}"
        else:
            raise ValueError(f"review the distribution terms for {name}")
        index.extend([f"{name} {version}  {package['license'] or 'see license file'}",
                      f"Source: {source}"])
        same = together.get(revision(Path(package["manifest_path"]).parent), [])
        try:
            found = crate_licenses(package, same)
        except ValueError as error:
            missing.append(str(error))
            continue
        for source, data in found.items():
            dest = "licenses/" + hashlib.sha256(data).hexdigest() + ".txt"
            files[dest] = data
            index.append(f"  {source}: {dest}")
        index.append("")
    if missing:
        raise ValueError("\n".join(missing))
    files["THIRD-PARTY-NOTICES.txt"] = "\n".join(index).encode()
    return files
