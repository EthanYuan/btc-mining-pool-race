# Race SDK and operator

[简体中文](README.zh-CN.md)

[Start the operator](../tools/race-operator/README.md) · [Configure five test players](../tools/race-npc/README.md) · [Wallet checks](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)

Run `make setup` and `make preflight` in the repository root. The SDK is a local TypeScript package for Node.js and browsers. The [round tests](test/round.mjs) build transactions with CCC. [The VM comparison](vm-check.mjs) uses inputs, outputs and proofs from the Rust VM tests for six settlement cases. The [operator tests](test/operator.mjs) cover missing history, pending transactions, timing and reorgs.

## Read a network

Use a trusted [profile](../docs/deployment.md) and a separate public manifest. The CLI selects Testnet3 or Testnet4 from the profile and checks both genesis hashes against the corresponding bundled manifest. The feed is optional for independent settlement. A map can be built before a Race deployment. Run from the repository root with a reachable Esplora API.

```sh
mkdir -p build
echo '{"start":3000000,"count":4,"groups":2}' > build/sample-testnet3.json
node race-sdk/race.mjs map config/feed.testnet3.example.json build/sample-testnet3.json > build/map-testnet3.json

echo '{"start":165524,"count":12,"groups":4}' > build/sample.json
node race-sdk/race.mjs map config/feed.example.json build/sample.json > build/map.json
```

The first command pair samples Testnet3, the second Testnet4. If Esplora requires your existing HTTP proxy and your Node.js version supports it, use `node --use-env-proxy` for these reads. Build the map on the network you will use for the round. Use [Testnet3 defaults](../config/operator.testnet3.example.json) or [Testnet4 defaults](../config/operator.example.json) for the corresponding operator.

The manual examples set `groups` for that sample only. Automatic renewals without carry use 96 blocks, skipping the two newest, and allow up to 32 horses. Sum positive outputs to the same script within each block. Rank scripts with at least one hit by descending hits, then ascending script bytes. Skip a script if any sampled coinbase paid both it and a previously selected script a positive amount, even in a block with no hit. Continue down the ranking. Co-payment cannot establish common ownership or detect addresses that only alternate.

A group scores one block when its script receives at least 90% of all positive coinbase outputs. Inspect the exact scripts, sample boundaries, ending hash and Molecule map hash. Names and tags are optional hex-encoded text. A label is not evidence of pool ownership. If changing the grouping, recompute the hash before publishing it.

## Check the pool map before opening

After building the SDK, check the generated JSON offline. You can substitute the path to a saved per-period map.

```sh
node race-sdk/check-map.mjs build/map.json
```

The check prints group and script counts, `mapBytes`, `remainingBytes` and `poolMapHash`. Map generation also reports used and remaining bytes. Register 2–32 groups with distinct scripts. The 4,096-byte limit covers the complete Molecule encoding of the mining payout scripts, optional names, tags and framing. The witness tag, player locks and display names and colours on the track are excluded. With one script per group and no labels or tags, 32 groups occupy 1,988 bytes for P2WPKH or 2,372 bytes for P2TR.

Excess size or a stale stored hash makes the check exit with an error. For a fresh map, shorten optional names or tags first, then verify all scripts and the new hash. The tool never drops scripts to fit. A carry requires the original map.

## Prepare a transaction

Use `node race-sdk/race.mjs ACTION config/feed.local.json build/job.json`. Without `--send` the result is a proposal that still needs funding and a signature where applicable. Outpoints use `0x<64 lowercase hex digits>:0`. A pool identifier is the 32-byte type args. Amounts and fees are decimal strings in shannons, except for Bitcoin amounts in satoshis. Use an empty, plain secp funding cell controlled by the operator.

| Action | Job fields and checks |
| --- | --- |
| `open` | `funding`, `mapFile` such as `build/map.json` and `reserveShannons`. Optional `targetHeight` and `schedule` override the network defaults. Check the generated pool id and target before signing. |
| `renew` | Add `pool`. Watch for outstanding carry. The original operator and carried prize terms must be preserved. |
| `collect`, `seal` | Supply `pool` and a funding input for collection. Rebuild typed history and compare the current live set with the indexer at the CKB tip. Collect at most 64 at a time. Sealing waits for no eligible gaps and checks the median of 37 headers. |
| `commit` | Supply `pool`, `inputs` with `previousTx` and `vout`, `outputs` with `script` and `amount`, and `fee`. After 24 CKB confirmations this returns a PSBT. A separate Bitcoin wallet must review, sign and broadcast before the lead deadline. |
| `settle` | Supply `pool` and `proofRpc`. Add the full `spvScript` for a backward search, or `commitment` containing `height`, `index` and `txid` for a known transaction. The tool follows CKB predecessors to recover the opening witness and checks the fixed target block. Rotating proof dependencies trigger a grouped retry. The contract verifies inclusion. |
| `request`, `refund` | Supply `pool`. Check the result deadline and the relative wait since the request. During the wait, settlement remains possible. |
| `refund-bet` | Supply `bet` as an outpoint. The entire stake goes to its recorded lock. |
| `cancel`, `close` | Supply `pool` and `funding`. Empty periods and idle pools have different rules. An outstanding prize stays in the pool. |

## Operation after deployment

`run` accepts a `pools` array of existing jobs with distinct pool IDs. Each pass inspects the live Round, processes at most one action per pool and isolates errors by pool. It can collect, seal, settle when proofs are available, request or complete a refund, resolve an empty period and renew. Supply map and reserve settings for renewal. Initiate each pool with `open`. Bitcoin commitment signing stays with the funding wallet. Monitor the PSBT handoff separately.

For a funded operator on a configured Testnet3 or Testnet4 deployment, `--send` uses `RACE_TESTNET_KEY` from the process environment. Leave `funding` out to select a live plain cell. The signer checks the fee ceiling, signed hash and VM estimate. `run --send --follow` repeats checks every 30 seconds. Persist the printed action records alongside the feed and the [independent report](../tools/omission-report/README.md). Never commit credentials. Keep signing separate from the public feed. The defaults contain no deployment or private keys.

After deployment, exercise both wallet paths, the actual proof service, a PSBT handoff, settlement, a missed deadline and independent refunds. Check confirmed CKB outputs against the VM results. If the history or a proof is missing, investigate the source and retry. A missing proof cannot establish that no commitment exists.
