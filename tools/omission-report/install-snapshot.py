"""Publish only completed observer snapshots. The web server follows a relative symlink."""
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import time

src, dst = map(Path, sys.argv[1:])
files = ("index.html", "evidence.json", "report.json", "summary.json")
dst.mkdir(exist_ok=True, mode=0o755)
target = dst / "testnet3"
if target.exists() and not target.is_symlink():
    raise ValueError("unexpected observer destination")

# Never follow a file supplied by the observation process.
directory = os.open(src, os.O_DIRECTORY | os.O_NOFOLLOW)
data = {}
for name in files:
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, "rb") as f:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= 128 * 1024 * 1024:
            raise ValueError(name)
        data[name] = f.read()
summary = json.loads(data["summary.json"])
if summary["sample"] is not False or not -120 <= time.time() - summary["timestamp"] <= 1800:
    raise ValueError("sample or stale report")
for name in ("evidence.json", "report.json"):
    other = json.loads(data[name])
    if other["block_hash"] != summary["anchor"] or other["height"] != summary["height"]:
        raise ValueError("observer checkpoint mismatch")
previous = os.readlink(target) if target.is_symlink() else None
stage = Path(tempfile.mkdtemp(dir=dst, prefix="snapshot-"))
for name, content in data.items():
    (stage / name).write_bytes(content)
    (stage / name).chmod(0o644)
stage.chmod(0o755)
link = dst / ("next-" + stage.name)
link.symlink_to(stage.name)
os.replace(link, target)
print("Published", stage.name, summary["height"])
# Retain the preceding snapshot for rollback and in-flight requests.
for old in dst.iterdir():
    if old.name in (previous, stage.name) or not re.fullmatch(r"snapshot-[a-z0-9_]{8}", old.name):
        continue
    if old.is_symlink() or not old.is_dir() or {x.name for x in old.iterdir()} != set(files):
        continue
    for name in files:
        (old / name).unlink()
    old.rmdir()
