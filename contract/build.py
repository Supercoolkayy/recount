"""Rebuild both Soroban probes. Never replace the deployed artifacts."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
TARGET = "wasm32v1-none"
BUILDS = {
    "legacy": ("585cece055bb50dcccdb3cb7a76526ecd14f0e5f3b82ca39713538ef4377e912", []),
    "current": ("39330652041bb190171c61002c0b4573b1efa5563ce18b2e7a6613b17be0bacf", ["--features", "current"]),
}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    target = (ROOT / os.environ.get("CARGO_TARGET_DIR", "target")).resolve()
    subprocess.run(["rustc", "--version"], cwd=ROOT, check=True)
    mismatches = []
    for name, (expected, features) in BUILDS.items():
        if digest(ROOT / f"{name}.wasm") != expected:
            raise SystemExit(f"Packaged {name}.wasm differs from the recorded Testnet build.")
        subprocess.run(
            ["cargo", "build", "--release", "--locked", "--target", TARGET,
             "--target-dir", str(target), *features],
            cwd=ROOT, check=True,
        )
        data = (target / TARGET / "release" / "recount_probe.wasm").read_bytes()
        actual = hashlib.sha256(data).hexdigest()
        print(f"{name}.wasm  {actual}", flush=True)
        (target / f"{name}.wasm").write_bytes(data)
        if actual != expected:
            mismatches.append(name)
    if mismatches:
        sys.exit("Rebuilt bytes differ for " + ", ".join(mismatches) +
                 ". Check Rust 1.89.0, compiler flags and build environment.")
    print("Both Wasm modules match the recorded bytes.")


if __name__ == "__main__":
    main()

