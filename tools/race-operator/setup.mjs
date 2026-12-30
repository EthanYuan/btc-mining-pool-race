import { realpathSync, symlinkSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// Use the exact CCC and Bitcoin dependencies built by make setup.
const pinned = realpathSync(
  new URL("../../race-sdk/node_modules", import.meta.url),
);
const local = fileURLToPath(new URL("./node_modules", import.meta.url));
if (!existsSync(local)) symlinkSync(pinned, local, "junction");
assert.equal(realpathSync(local), pinned);
await import("@ckb-ccc/bitcoin");
