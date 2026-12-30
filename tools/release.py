"""Test, verify all pinned transitions and emit a deterministic T3EX archive."""
import argparse
import json
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("stock", type=Path, help="Verified pre-hook T3EX 0.1.17 or 0.1.18 ASAR")
    args = parser.parse_args()
    archive = args.stock.resolve(strict=True)
    subprocess.run(["node", "--test"], cwd=ROOT, check=True)
    subprocess.run(["node", "tools/build-package.cjs", archive], cwd=ROOT, check=True)
    staged = ROOT / "dist" / "package"
    manifest = json.loads((staged / "plugin.json").read_bytes())
    entries = manifest["entries"]
    files = ["plugin.json", *entries["web"], *entries["styles"], entries["server"], "LICENSE"]
    target = ROOT / "dist" / f't3-orchestrator-{manifest["version"]}.zip'
    pending = target.with_suffix(".zip.pending")
    try:
        with zipfile.ZipFile(pending, "w") as output:
            for name in files:
                entry = zipfile.ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                source = ROOT / name if name == "LICENSE" else staged / name
                output.writestr(entry, source.read_bytes())
        with zipfile.ZipFile(pending) as check:
            if check.namelist() != files or check.testzip() is not None:
                raise ValueError("Corrupt T3EX archive")
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print(target)


if __name__ == "__main__":
    main()
