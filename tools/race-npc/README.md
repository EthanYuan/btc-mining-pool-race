# Run five test players through the React form

[简体中文](README.zh-CN.md) · [Start the operator](../race-operator/README.md) · [Example](testnet3.example.json)

The tool renders the live React player in jsdom, chooses a horse, fills in the stake and submits through the CCC UniSat adapter and a dedicated test signer. The [browser checks](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599) separately cover extension discovery, prompts and manual signatures.

## Configure

Follow the operator guide for make setup, RUN, manifest and credentials. Use Node.js 22.22 from the repository root. Standalone runs can use `RACE_NPC_CREDENTIALS`. A service manager's `CREDENTIALS_DIRECTORY` takes precedence. Supply five different 32-byte test credentials in owner-only files player1.key through player5.key.

```bash
npm ci --ignore-scripts --prefix tools/race-npc
npm run build --prefix tools/race-npc
cp -n tools/race-npc/testnet3.example.json "$RUN/npc.json"
node tools/race-npc/dist/run.mjs --config "$RUN/npc.json" --addresses
```

1. Copy the public lock hashes into lockHashes in npc.json. Fund each corresponding ckt1 address with test CKB. A plain CKB lock and a Bitcoin identity using OmniLock have separate balances.
2. Set feed to the HTTPS service root, such as `https://race.example.org/testnet3`, without /v1. The manifest and state paths are relative to the configuration file. Replace pools with the full list of allowed pool IDs.
3. For integrated operation, keep state as npc and manifest as testnet3.json. Use player1 through player5 in order. Players first cover distinct horses in a shuffled order, then choose randomly. Each account enters once per opening with 300 to 310 test CKB and a fee ceiling of 1,000,000 shannons.
4. The example maxTotalCKB of 1,550 counts stakes across all receipts in that state directory including pending submissions. Refunds do not reset it. Set a cumulative budget or omit the field only when continuous testing is authorized. This tool supports Testnet3 only.

## Preview or run

For a standalone preview, set EVENT to the global event number shown in the lobby. Run the following from the repository root. A preview may save a local plan. It never signs or broadcasts. Ineligible periods are skipped.

```bash
node tools/race-npc/dist/run.mjs --config "$RUN/npc.json" --event "$EVENT"
```

Append `--send` to broadcast in standalone mode. Add `--watch` for polling. When the operator enables npc, let it schedule the players and keep standalone processes stopped. Funds, eligible maps, confirmations, available seats and time remaining affect submission.

STOP-OPEN, PAUSE or STOP-WORKER in the configuration or state directory stops subsequent tests. Each opening outpoint and account has a single .bet.json receipt. It records the hash before broadcast. If the result is ambiguous, check the chain and collected roster and retain the receipt to prevent duplicates.
