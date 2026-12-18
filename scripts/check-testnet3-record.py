#!/usr/bin/env python3
"""Check the recorded Testnet3 release against a matching local inventory, offline."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / "deployments/testnet3-v4"
inventory = Path(sys.argv[1]) if len(sys.argv) == 2 else root / "build/preflight-testnet3/inventory.json"
record = json.loads((folder / "testnet3.json").read_text())
feed = json.loads((folder / "feed.testnet3.json").read_text())
operator = json.loads((folder / "operator.testnet3.json").read_text())
compiled = json.loads(inventory.read_text())
blank = json.loads((root / "deployments/testnet3.json").read_text())


def check(ok, message):
    if not ok:
        raise SystemExit(message)


check(blank["deployment"] is None, "Keep the default preflight template unconfigured")
for field in ("network", "ckbGenesis", "bitcoinGenesis"):
    check(record[field] == blank[field] == compiled[field], "Different network: " + field)
for profile in (feed, operator):
    check(profile["network"] == record["network"] == "Testnet3", "Expected Bitcoin Testnet3")
    check(profile["manifest"] == "testnet3.json", "Unexpected manifest path")
watch = feed["watch"]
pools = watch["pools"]
# A through M already have on-chain history. Additional pools may be appended.
check(len(pools) >= 13, "Missing recorded pools A through M")
check(all(isinstance(pool, str) and re.fullmatch(r"0x[0-9a-f]{64}", pool) for pool in pools),
      "Invalid pool ID")
check(len(set(pools)) == len(pools), "Duplicate pool IDs")
check(watch["fromBlock"] == 23397470, "Start at the earliest opening")
deployment = record["deployment"]
binary, = compiled["contracts"]
for field in ("codeHash", "hashType"):
    check(deployment[field] == binary[field], "Different contract build: " + field)
check(binary["bytes"] == 126896 and binary["minimumSecpCellShannons"] == "12695700000000",
      "Different code cell size")
print(f"Testnet3 v4 inventory and {len(pools)}-pool profile match. Verify the live code and SPV cells separately.")
