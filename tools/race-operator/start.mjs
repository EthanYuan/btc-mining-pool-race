import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { config } from "./policy.mjs";

// Resolve the network before importing a wallet or the testnet service.
const policy = config(JSON.parse(readFileSync("policy.json", "utf8")));
const action = process.argv[2];
assert.equal(process.argv.length, 3, "Choose exactly one operation");
if (policy.network === "Mainnet") {
  assert.equal(action, "--check", "Mainnet supports configuration checks only");
  console.log(
    "Mainnet: read-only configuration. Signing, NPCs and faucets are disabled.",
  );
} else if (action === "--init") {
  await import("./init.mjs");
} else {
  assert.ok(["--run-testnet3", "--check"].includes(action));
  await import("./driver.mjs");
}
