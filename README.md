# btc-mining-pool-race

English | [简体中文](README.zh-CN.md)

![Mining pools race along a track towards the Bitcoin block at the finish line](docs/images/banner.svg)

Predict which registered payout group will receive at least 90% of the positive coinbase output total at Bitcoin height H. Only that block counts. Labels are informational. The registered scripts determine the result.

> **Testnet PoC.** The [recorded v4 deployment](docs/testnet3-runbook.md) runs on CKB testnet and Bitcoin Testnet3. Default builds use empty manifests. Mainnet is read-only.

## Run the Playground locally

Use Node.js 22.12+ (22.x), npm and GNU Make. From the repository root, run `make setup-js` once and again after a lockfile change. Then start the local player.

```sh
make setup-js
npm --prefix apps/web run playground
```

Open the [local Playground](http://127.0.0.1:5173/?mode=playground&lang=en) on the port Vite prints. It uses simulated CKB and needs no wallet, node or operator. Stop with Ctrl+C. [Replay examples](apps/web/README.md#scripted-replays) include payouts, refunds and missed bets.

Production builds exclude the Playground. Old practice links open the live lobby for the specified network, defaulting to Testnet3 for these links. They discard practice selections and never submit a bet.

## Preview a full field locally

After `make setup-js`, run this from the repository root.

```sh
npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5186 --strictPort
```

Open the [16-horse preview](http://127.0.0.1:5186/track.html?size=16&lang=en). Switch between 2, 4, 5, 6, 8, 12, 16, 24 and 32 runners. The preview uses the lobby renderer and coinbase classifier with simulated blocks. It needs no wallet or node and stays out of the production build. [Try the camera and finish scenes](apps/web/README.md#preview-a-full-field-locally)

## Start the operator

For a new pool, follow the [SDK guide](race-sdk/README.md) to build a map, open a period and retain receipts. To renew a Ready pool you control, run `make setup`, `make preflight` and `node tools/race-operator/setup.mjs` from the repository root. Prepare isolated state and credentials using the [operator guide](tools/race-operator/README.md). Run `--init` only on first import.

```bash
ROOT="$PWD"
cd "$HOME/.local/state/race-testnet3" || exit 1
node "$ROOT/tools/race-operator/start.mjs" --check
```

After checking the output, use the same entry point with `--run-testnet3` to sign and broadcast. The [five test players](tools/race-npc/README.md) are optional and disabled by default. See the [settlement report](https://github.com/EthanYuan/btc-mining-pool-race/issues/45) and [browser wallet results](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599).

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
- Register 2–32 groups of mining payout scripts per period. The complete encoded map must fit in 4,096 bytes. [Check the map offline](race-sdk/README.md#check-the-pool-map-before-opening).
- A period accepts up to 2,000 entries. The prize carries as one checked amount with no period limit. A later period accepts a fresh roster.
- There is no catch-all option. A change of payout script can void this period. After a reorg, check the block at H again and use confirmed CKB outputs for actual payments.
- Indexer lag, transaction conflicts or deliberate exclusion can leave out eligible bets. A report cannot establish intent or decide who should win a tie at the cap.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): data structures, the rules for each transaction, what each rule stops, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Using BTCC

Race uses compact BTCC layout `0x01`. `cellCommitment({ outPoint, blockHash })` binds the original sealed Cell and its creation block. One exact match is sufficient, so several rounds may share a transaction. The contract separately checks the deadline and target block.

## Progress

| Milestone | Status |
| --- | --- |
| Race v4 in CKB-VM | Opening, admission by block, displacement, sealing, SPV settlement, pending rescue, full and individual refunds, rollover and closure. Tests cover 2,000 entries. |
| [TypeScript SDK and CLI](race-sdk/README.md) | CCC transaction builders, map generation, offline map size and hash checks, PSBT handoff and independent settlement. Six settlement cases are compared with real VM inputs and outputs. Testnet3 rounds include live dual-proof settlements. |
| BTCC | The SDK and contract use the compact Cell reference. Race accepts a matching marker and checks the seal separately. |
| [Network configuration](docs/deployment.md) | Bitcoin Testnet3 and Testnet4 share CKB testnet. Each has its own manifest, feed profile and index. All three profiles, including mainnet, support offline checks. The [Testnet3 v4 runbook](docs/testnet3-runbook.md) includes a verified code cell and 13-pool profile. See [transactions for 15 completed periods](https://github.com/EthanYuan/btc-mining-pool-race/issues/45). |
| Operator and observers | [SQLite feed](apps/race-feed/README.md), policy-driven pool checks, Testnet3 commitments using up to four confirmed inputs and an [independent omission report](tools/omission-report/README.md). The operator resumes a timed-out refund from the request receipt even after it has spent the seal. The worker rechecks the canonical seal, resumes a bounded Bitcoin scan, and recovers expired reservations before continuing the two-step refund. The Testnet3 feed and operator can fail over between Esplora providers. The operator requires two independent confirmations for releasing reservations and validating a missing commitment's cutoff block. |
| Public observer | [Reproduce the report](tools/omission-report/README.md#run-the-testnet3-observer-and-fee-report). The Testnet3 navigation links to the independent report. Expand the historical omission rate for counts and timing. Each race shows its own network fees and explains refunds for unmatched blocks. |
| Help advance races | On Testnet3, players can preview and fund sealing, a Bitcoin commitment, settlement, a refund request or the final refund. The wallet pays the network fee. Opening and collection remain with the operator. Refunding races leave the live track and show whether the wait has ended. During the refund wait, the player shows the earliest refund time and only offers settlement when the proofs verify. |
| Player time | Opening, closing and refund times use the browser time zone with its UTC offset. |
| Candidate selection | Before each renewal without a carry, the operator skips the two newest blocks and ranks scripts over the preceding 96. It skips scripts paid alongside a selected candidate. A field has 2–32 horses. A carry preserves the original map. |
| Browse horses | On desktop and mobile, fields over four offer sorting by stake share or number. Five or six horses start in number order. Larger fields start in descending order of admitted stake, with ties by number. Page with the desktop arrows or scroll vertically on mobile. Sorting preserves the pick, camera and stake. |
| Race card | Shared labels distinguish the hit rate over the latest 12 Bitcoin blocks from the share of stakes admitted this period. Pick a horse to follow it and enter a stake. The compact wallet button shows the horse and amount on separate lines when ready to submit. Switching the camera alone leaves the pick intact. Tickets open by default, 20 per page. New Testnet3 periods without carry default to 2,000 entries, collected in batches of up to 64. |
| Bitcoin replay | Each runner follows its registered script group. Replay up to 12 linked coinbase payments. Historical share affects pace, never settlement. |
| Race results | Each payout names the winning horse and shows the paid amount from the settlement outputs. Refunded horses rest. The connected testnet address shows its available CKB. Tickets are rechecked after signing. |
| Target block | The provisional Bitcoin observation shows the 90% threshold in satoshis and how far a single leading horse fell short. |
| Live statistics | Compare registered scripts over 24, 72 or 144 linked Bitcoin blocks. The feed can reconnect the history when more than 12 blocks arrive between polls. Rank groups and players by confirmed results or actual prize receipts. The My bets tab keeps public lock queries separate. |
| [Blockrace](apps/web/README.md) | Testnet3, Testnet4 and read-only mainnet share the live lobby. The Playground runs on the local development server only. The CCC wallet picker accepts fee-rate wrappers of the configured testnet client and verifies the selected account. |
| [Operator](tools/race-operator/README.md) and [test players](tools/race-npc/README.md) | Stagger Testnet3 renewals, collect, seal, commit and settle. Test players and free faucet requests are opt-in. |
| Schedule | Every card shows the BTC target height for that period. Search by height (e.g. `#5,416,576`), event or pool in both the local Playground and the live lobby. The feed stores event numbers. Pool letters follow watch order. Receipts retain the on-chain pool ID and period. Unplanned races are numbered by opening height. Live events stay together in a responsive six-column grid. Other events are paged. |
| Bet receipts | Follow submissions into the roster by pool, period and Bet output. The ticket checks the Bitcoin commitment window before prompting the wallet. |
| Track | All 2–32 horses share one course with distinct bilingual names and colours. Watch the full field, follow your tickets automatically or pin a number. A close-up brings the tracked horse forward and connects its name to its saddle number. All lanes run inside the far rail. Bitcoin blocks and coinbase payments shape the chase. CKB advances light the rail. Fullscreen, pause and reduced motion are available. Settlement alone determines payouts. |
| Contract build | Check the deployed Testnet3 v4 code hash with Clang 18 on Ubuntu 24.04. |
| Testnet3 renewals | Renew Ready pools independently and reserve distinct Bitcoin targets for active periods. The dedicated player build checks v4 wallet access. The chain status row shows refresh failures and the last verified time. Time zone tests accept both GMT and GMT+0 for UTC. |
| Live tickets | Show available rounds first, distinguish full and closed rosters, share a pool and period link and check the stake before signing with the connected wallet. |
| Player Q&A | Open Q&A in the header of the local Playground or live lobby to check roster inclusion, results, payouts, carry and refunds. |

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
tools/race-operator/ Testnet3 worker and separate read-only mainnet check
tools/race-npc/      React player and CCC test signer
apps/                Read-only feed and player page
deployments/         Deployment info: networks, contract addresses, SPV instance
```

## Dependencies

The [setup script](scripts/dependencies.sh) pins the [Rust verification crates and vectors](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/c1f8f3185f5842dc5566f1bb5cb054ff74c17ad0/verification) and [CCC Bitcoin package](https://github.com/Chengxing-Alter-Ego/ccc/tree/8e1cf6204a2ceac4396adadbf97dad34a8e6eff1/packages/bitcoin). It compares the BTCC fixtures before building.

## License

[MIT](LICENSE)
