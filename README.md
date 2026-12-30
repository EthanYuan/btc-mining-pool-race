# btc-mining-pool-race

English | [简体中文](README.zh-CN.md)

![Mining pools race along a track towards the Bitcoin block at the finish line](docs/images/banner.svg)

Predict which registered payout group will receive at least 90% of the positive coinbase output total at Bitcoin height H. Only that block counts. Labels are informational. The registered scripts determine the result.

> **Testnet PoC.** The VM, SDK and player can be checked locally. No Race contract is registered. Mainnet is for observation only.

## How a round works

![Opening, sealing and settling from the single target block](docs/images/overview.svg)

1. **Open automatically.** The operator sets each pool’s options and schedule. Pools run in parallel. Periods in a pool run in sequence. A global event number is for lookup only.
2. **Bet.** The full capacity of each Bet is at risk, starting at 300 test CKB. Check the pool, period, scripts, change and fee before signing.
3. **Collect and seal.** Only the operator collects bets. Earlier creation heights take priority. Existing entries win ties. By default betting stops at minute 60. The operator checks indexer progress and pending batches before sealing opens at minute 90. Confirmation of the seal fixes the roster.
4. **Commit.** Anyone may record the sealed reference on Bitcoin by H minus six.
5. **Verify.** Wait for at least five blocks on top of H. Check the commitment and the coinbase at H with two proofs against one SPV client. Later blocks only add depth.
6. **Settle.** Pay current winners in proportion to their stakes. Charge the agreed rate once on the entire pot, including prior prizes. If a registered group qualifies and nobody backed it, all current stakes join the prize for the next period of the same pool. Those bets have lost and have no further claim.

If no group qualifies at H, return current stakes and preserve the prior prize. An invalid or missing proof must use the separate timeout process unless valid evidence arrives.

## If the operator goes away

Anyone can complete an eligible current-period settlement or refund. Only the original operator can start another period. A prize can remain locked indefinitely if that operator disappears.

- **With a nonempty roster**, anyone can seal it at the scheduled time, commit it on Bitcoin and settle. No other party can add bets.
- **If no bets were collected**, players can refund their independent bets. An empty period holding a prize can return to Ready after its deadline. The owner may recover only the balance above the prize and occupied capacity. No takeover or refund of prior losses is possible.
- **Uncollected bets** can be refunded by anyone at the time encoded in each Bet. The full stake goes to its original payout lock. The submitter funds transaction fees separately.
- **Independent reporting** replays public history. It shows missed bets and expected places for sealed periods per operator. Late bets, excess demand, same-height exclusions and unsealed periods appear separately. A report cannot change the roster or payments.
- **A sealed round that never gets its proofs** is refunded in two transactions, and anyone can send both. Once the round's result deadline has passed, someone requests a current-period refund. The waiting period runs from the moment that request confirms. Once it has passed, the refund transaction can be sent, and it returns only current stakes. The end of the wait only opens the refund. Until the refund transaction confirms, the round can still be settled with valid proofs.

## Limits you should know

- **On testnet the result can be manipulated.** Mining a testnet block costs almost nothing, so anyone can mine the target block themselves. This proof of concept validates the flow: collecting, sealing, fetching proofs and settling.
- A period accepts up to 2,000 entries. The prize carries as one checked amount with no period limit. A later period accepts a fresh roster.
- There is no catch-all option. A change of payout script can void this period. After a reorg, check the block at H again and use confirmed CKB outputs for actual payments.
- Indexer lag, transaction conflicts or deliberate exclusion can leave out eligible bets. A report cannot establish intent or decide who should win a tie at the cap.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): data structures, the rules for each transaction, what each rule stops, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Progress

| Milestone | Status |
| --- | --- |
| Race v4 in CKB-VM | Opening, admission by block, displacement, sealing, SPV settlement, pending rescue, full and individual refunds, rollover and closure. Tests cover 2,000 entries. |
| [TypeScript SDK and CLI](race-sdk/README.md) | CCC transaction builders, map generation, PSBT handoff and independent settlement. Six settlement cases are compared with real VM inputs and outputs. A live round requires deployment. |
| [Network configuration](docs/deployment.md) | Bitcoin Testnet3 and Testnet4 share CKB testnet. Each has its own manifest, feed profile and index. All three profiles, including mainnet, support offline checks. No Race deployment is registered. |
| Operator and observers | [SQLite feed](apps/race-feed/README.md), policy-driven pool checks and an [independent omission report](tools/omission-report/README.md). |
| [Blockrace](apps/web/README.md) | Testnet3, Testnet4, read-only mainnet and isolated Playground. UniSat transactions require a configured testnet. |
| Player Q&A | Open Q&A in the header in Playground or on a network to check roster inclusion, results, payouts, carry and refunds. |

## Contract checks

Use Rust 1.100.0 as pinned in `rust-toolchain.toml` with rustfmt, Clippy and the RISC-V target, Python 3.11+, clang, GNU Make and Node.js 22.12+. Run `make setup` once. For existing clones containing both exact revisions, run `bash scripts/dependencies.sh /path/to/spv /path/to/ccc` first. Run `make preflight` offline to check the contracts, SDK, web app and profiles. The command writes RISC-V binaries, CKB code hashes and minimum code cell capacities to `build/preflight-testnet3/` for Testnet3 and `build/preflight-testnet/` for Testnet4. To prepare an unsigned ckb-cli recipe, use `python3 scripts/preflight.py --network testnet3 --lock-args PUBLIC_LOCK_ARGS` with the deployer's public 20-byte secp lock args. For Testnet4, use `--network testnet`. Inspect the recipe in the corresponding directory. No command above signs or deploys anything. Record verified on-chain outpoints and SPV identity only after deployment.

```sh
rustup toolchain install --no-self-update
make setup
make preflight
```

Version 4 derives the pool ID by hashing the previous outpoint of input zero and absolute opening output index (little-endian u64). Periods start at one. The witness at the opening output index carries the PoolMap.

The contract uses `race-judge` to validate the pool map when a round opens. The same library reads the coinbase with `btc-tx` and adds up the satoshis paid to every registered script for each option. The offline replay uses two fixed options. The first two blocks pay different registered options, and the third pays neither. With a mapping that excludes the first payout, a miss at 840,000 stays a miss. Evidence for 840,001 is rejected for that target. The fixtures come from mainnet blocks [840,000](https://blockstream.info/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5), [840,001](https://blockstream.info/block/00000000000000000001b48a75d5a3077913f3f441eb7e08c13c43f768db2463) and [840,002](https://blockstream.info/block/00000000000000000002c0cc73626b56fb3ee1ce605b0ce125cc4fb58775a0a9).

The PoC test build sets the contract fee ceiling to 1,000,000 shannons (0.01 CKB). A deployment selects its ceiling at build time using `RACE_FEE_CEILING_SHANNONS` and records it with the deployed script.

## Layout

The contract, its Molecule schema and VM integration tests are in `contracts/race/`.

```txt
contracts/race/      The contract; data definitions live here to begin with
crates/race-judge/   Pool mapping, target block judging and reference payouts
race-sdk/            CCC transaction builders, operator and settlement CLI
apps/                Read-only feed and player page
deployments/         Deployment info: networks, contract addresses, SPV instance
```

## Dependencies

The [setup script](scripts/dependencies.sh) pins the [Rust verification crates and vectors](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/fd8ba4257020306c6bae466b0748bd1e42325de0/verification) and [CCC Bitcoin package](https://github.com/Chengxing-Alter-Ego/ccc/tree/28fac9297c862645996d7db9d7d90fe388b0c49a/packages/bitcoin). It compares the BTCC fixtures before building. Both revisions are on contribution forks.

## License

[MIT](LICENSE)
