English | [简体中文](testnet3-runbook.zh-CN.md)

# Running the recorded Testnet3 deployment

[Start the operator](../tools/race-operator/README.md) · [Configure five test players](../tools/race-npc/README.md) · [Wallet checks](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)

The [v4 manifest](../deployments/testnet3-v4/testnet3.json) identifies a real CKB testnet code cell. The [feed profile](../deployments/testnet3-v4/feed.testnet3.json) follows 13 pools (A through M) from the first opening. The [operator profile](../deployments/testnet3-v4/operator.testnet3.json) records the first round defaults. Each later period has its own on-chain terms. The default manifests remain unconfigured for offline builds.

## Verify the contract

| Field | Recorded value |
| --- | --- |
| CKB testnet code | [Transaction](https://pudge.explorer.nervos.org/transaction/0x77d4c219e2b494ba9451c0ea8e1b1d1cf4f47c673835383a8b2297be3b03e911), output 0, height 23,397,428 |
| CKB script | `data2`, `0x33383220e4849543156e535c9dab0605bb1aaa396d1984c881a3b91861fd0a50` |
| Binary and cell | 126,896 bytes, 126,957 CKB held by a standard secp lock, 127,360 shannons in network fees |
| Bitcoin | Testnet3, with the SPV instance recorded in the manifest |

Use the [pinned toolchain](../AGENTS.md) and run these commands from the repository root. The optional record check targets this exact build. A later build with a different code hash requires separate verification.

```sh
make setup
make preflight
python3 scripts/check-testnet3-record.py
cargo build --locked --offline --release -p race-feed
target/release/race-feed check-config deployments/testnet3-v4/feed.testnet3.json
```

For an independent check, read the transaction, canonical header and live code output from a trusted CKB testnet node. Compare all bytes with `build/preflight-testnet3/mining-pool-race` and verify the lock and both genesis hashes. Check fresh proofs against the live SPV type. A changed SPV instance needs a separate review. Keep the code cell unspent while any live period depends on it.

For a fresh deployment, generate an unsigned recipe with `python3 scripts/preflight.py --network testnet3 --lock-args PUBLIC_LOCK_ARGS`. Fund the minimum cell capacity plus fees and change. The recorded deployment was signed with CCC by the same operator that opened the pools. Check the committed output before creating a new profile. The [contract](../contracts/race/src/period.rs) and feed use [race-judge](../crates/race-judge/src/lib.rs), a `no_std` Rust crate with `alloc`. The [SDK](../race-sdk/src/index.ts) computes expected outputs in TypeScript. The contract validates proofs, transitions and payments independently. The VM comparisons cover prize, carry and no hit both before and during a refund request.

## Run the feed and player

```sh
target/release/race-feed serve deployments/testnet3-v4/feed.testnet3.json build/testnet3-v4.sqlite 8789
```

In another shell, check `curl -fsS http://127.0.0.1:8789/v1/snapshot`. Compare `network`, `genesis`, `bitcoinGenesis`, deployment and all pool IDs. Use separate SQLite files per network and watch configuration. The feed reads confirmed history and has no signing key. Allow it to catch up before accepting entries.

Build the player in a disposable source copy with the verified manifest. These commands assume the SDK and web dependencies were built above.

```sh
set -eu
repo=$PWD
stage=$(mktemp -d "$repo/build/player.XXXXXXXX")
mkdir -p "$stage/apps/web"
cp -R config deployments "$stage/"
cp -R apps/web/src apps/web/public apps/web/index.html apps/web/*.json apps/web/vite.config.ts "$stage/apps/web/"
ln -s "$repo/race-sdk" "$stage/race-sdk"
ln -s "$repo/apps/web/node_modules" "$stage/apps/web/node_modules"
cp deployments/testnet3-v4/testnet3.json "$stage/deployments/testnet3.json"
npm run build --prefix "$stage/apps/web"
npm run dev --prefix "$stage/apps/web"
```

Use `/?network=testnet3` on the displayed local origin. Vite proxies `/testnet3/v1/` to the loopback feed. For a server, deploy the generated `dist` directory behind HTTPS. Forward GET requests under `/testnet3/v1/` to `127.0.0.1:8789/v1/` without credentials. Keep the Testnet4 path `/v1/` on its own port. Bind internal listeners to loopback. Check the player snapshot after each release. Preserve the previous web bundle and matching database before a migration. Stop the writer before copying a SQLite volume. Monitor certificate renewal, service health and both chain heights.

## Operate and reconcile

1. Use separate test wallets. The operator needs CKB for the contract, reserves and fees, plus confirmed Testnet3 UTXOs for commitments. Each player needs CKB on the actual payout lock. UniSat uses a Bitcoin identity with OmniLock. An ordinary CKB secp address has a separate balance.
2. Create the script map from the chosen Bitcoin network. Inspect the exact scripts and the final sample block. Names do not establish miner identity. A group wins when its scripts receive at least 90% of the target coinbase amount. The map is committed at opening.
3. Use the [SDK commands](../race-sdk/README.md) to prepare open, collect, seal, commit, settle and refund jobs. Record each operation by pool and period. Wait for 24 opening confirmations. Entry closes at least 60 seconds before the deadline and requires enough blocks for the commitment. Verify chronological priority, include eligible bets and wait for the CKB median time before sealing.
4. Verify 24 seal confirmations and the exact CKB outpoint and block hash. Sign the BTCC PSBT separately. For this run the commitment had to be mined by H−6. Wait until H+5, fetch both proofs against a common SPV dependency and verify the CKB settlement outputs by index and lock. Recheck chain anchors after a reorganization.
5. A hit with no matching stake rolls the prize into the same pool. Preserve the terms on renewal. A miss returns current stakes and preserves any earlier carry. A timeout request still permits proof-based settlement during the wait. Uncollected bets have a separate return path. Account for network fees, operator fees, reserve and carry separately.
6. Check the [independent omission report](../tools/omission-report/README.md) against the selected pool types. A confirmed Bet and a roster slot have different meanings. The player checks the exact submitted output against that period's roster.

## Pool identity and renewal

The snapshot exposes the ordered watch list in `deployment.pools`. The lobby assigns A through G in that order. Append IDs without reordering or removing earlier entries to preserve the labels. These letters have no authority over a transaction. The full pool ID is the Race type script argument. The operator lock can be shared across many pools. The payout scripts used to judge Bitcoin blocks are separate from this lock.

The feed indexes confirmed CKB outputs and groups records by pool ID and period. The player polls the snapshot, then requests the roster and bets for that exact pair. Settled periods remain under Finished. The operator spends its Ready output in a new opening transaction to advance the period. Cancellation of an empty pool with zero carry consumes its output. A replacement needs a fresh pool ID and watch entry.

The deployment assigns event numbers for cross-pool lookup. Preserve reservations and existing numbers on rebuild. New unreserved entries use opening height, then pool ID and numeric period as tie breakers. Before switching profiles, compare the pool, period and opening outpoint of each historical event.

## Test evidence

The [settlement report](https://github.com/EthanYuan/btc-mining-pool-race/issues/45) covers 80 bets in 15 completed periods. The first eight periods are detailed below. See the [wallet checks](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599) for MetaMask and JoyID signatures and roster inclusion.

The [checkpoint for eight completed periods](https://github.com/EthanYuan/btc-mining-pool-race/issues/45) links all 45 bets with the opening, collection, commitment and payment transactions for each case. The 19,700 test CKB staked funded 10,094 CKB in prizes, 9,400 CKB in returns and 206 CKB in operator fees.

Five test users entered each of the seven initial pools. The open-entry pool included five extra transactions from the same users through the React ticket, CCC UniSat adapter and a local test signing provider. The live browser showed the ten entries, four choices and 4,200 CKB. The native extension confirmation popup was outside this test. Wallet signing and the public feed ran separately.

- [Public entry](https://pudge.explorer.nervos.org/transaction/0xa0764d99489bb0fa37564004d393b72020e3cc07876da97af447e35a2e137ec6) and [collection](https://pudge.explorer.nervos.org/transaction/0x94613d7886b90a39479243d3b99bfc953113470783911fd4cdd190d51b765d31).
- [Earlier bet admitted and displaced stake returned](https://pudge.explorer.nervos.org/transaction/0x17e139ec8d09c487c882ee528ead5cef51a97e19f72e23e92095320d234842ca) and [remaining four stakes refunded](https://pudge.explorer.nervos.org/transaction/0x93c468d66fb86e9c193f4a00b5bf516b823bedcff99fab1cba1a0e185f8ee45a).
- [Five individual returns](https://pudge.explorer.nervos.org/transaction/0x28ceec3b8960395eeb06cdfee8e847410a90d7ad836d70da0789f971bb2a7b1b) and [empty period cancellation](https://pudge.explorer.nervos.org/transaction/0x9e854b76e1df947a54edd6be988f21a8c5032636165fba308a4da968d6093bfb).

## Worked round with a pending refund

Five players staked 2,100 test CKB in period 1. The operator sealed the roster and posted the Bitcoin commitment. The result deadline passed before the target block was available. A refund request started a six-hour wait. The two proofs arrived during that interval, so the contract accepted the payouts.

| Step | Chain and height | Transaction |
| --- | --- | --- |
| Open | CKB 23,397,553 | [0xff4a79e0…19d94f](https://pudge.explorer.nervos.org/transaction/0xff4a79e0f991cdb2912da0ff05ca4d3b10814971b4ced6c87bd3a22c7319d94f) |
| Bet 1 | CKB 23,397,587 | [0x9221e218…7494b4](https://pudge.explorer.nervos.org/transaction/0x9221e218e64e111e70af0b2144df0b8583bb40d08dc79660ef1ec5889f7494b4) |
| Bet 2 | CKB 23,397,587 | [0xf5b5212d…213762](https://pudge.explorer.nervos.org/transaction/0xf5b5212d75779876914a025cd36c15dccbf41851a145016703697acbe8213762) |
| Bet 3 | CKB 23,397,587 | [0xc6d2eb41…7f6017](https://pudge.explorer.nervos.org/transaction/0xc6d2eb41b47606a498fb18a895095845c9df8f46442012bd6f9a15ce6e7f6017) |
| Bet 4 | CKB 23,397,587 | [0x4b177593…be92bc](https://pudge.explorer.nervos.org/transaction/0x4b17759368b3c2e3a40acbdfc1bc4dcdcf436dd1672e56c264db370eabbe92bc) |
| Bet 5 | CKB 23,397,587 | [0xf90f2cfb…52b23c](https://pudge.explorer.nervos.org/transaction/0xf90f2cfbeec7df6a4b6eb1f88d46371b56271207b69c49b2747cf161c552b23c) |
| Collect | CKB 23,397,594 | [0x5a6ee148…fc4738](https://pudge.explorer.nervos.org/transaction/0x5a6ee148790bfc9915fd15c8b175b633fcfd9a4ae9bb169d74c1ce0ba5fc4738) |
| Seal | CKB 23,397,860 | [0xd51beca7…c76727](https://pudge.explorer.nervos.org/transaction/0xd51beca75b3da5eb25cf43e68f6c6415cc6f7fabeb9db69f6eaf92bf61c76727) |
| BTCC commitment | BTC 5,416,121 | [d87fc0bc…33811b](https://mempool.space/testnet/tx/d87fc0bcff388e6db2e1c2a166745fdaa75de56801d7161988d8b8bca933811b) |
| Request a refund | CKB 23,397,918 | [0xd8eac4e5…6110e3](https://pudge.explorer.nervos.org/transaction/0xd8eac4e5f2dbaf84f75522beef76ef1b43af96f1c40512274e669726bb6110e3) |
| Target coinbase | BTC 5,416,132 | [e38461eb…332b8c](https://mempool.space/testnet/tx/e38461eb1f461deccc091ab7bb7061e03eca0c6436f2d222455ec81da8332b8c) |
| Verify proofs and pay | CKB 23,398,702 | [0x56ec9dd1…2c27b8](https://pudge.explorer.nervos.org/transaction/0x56ec9dd1cbe85954fa10b1493d74ec53583a64e4ed318688c0e0c1d91c2c27b8) |

The two scripts in group 1 that received funds accounted for all 43,877 sat in the coinbase. Group 1 had 1,200 CKB staked. After the 2% fee of 42 CKB, the three winners split 2,058 CKB in proportion to their stakes. The table uses one-based group numbers and zero-based output indices.

| Bet | Group | Stake (CKB) | Payout (CKB) | Settlement output |
| --- | --- | ---: | ---: | --- |
| 1 | 1 | 300 | 514.5 | 0 |
| 2 | 2 | 500 | 0 | — |
| 3 | 2 | 400 | 0 | — |
| 4 | 1 | 500 | 857.5 | 1 |
| 5 | 1 | 400 | 686 | 2 |

Other periods show a [script miss](https://pudge.explorer.nervos.org/transaction/0xb986a27e95c2a27c198cc5bd525b35a8454391ee4989699b49e950351d60d66d) returning 2,300 CKB, a 2,000 CKB carry [0xa91648f5…51436f](https://pudge.explorer.nervos.org/transaction/0xa91648f5528fbf3ed7148ae2a466d27c840e9e1eb5e2d7e1e9b6f2dba451436f) and a ten-entry payout [0x6f3f3d22…66379c](https://pudge.explorer.nervos.org/transaction/0x6f3f3d22bc992153eccaac633fb18f65f02ebfdf6974ce29d32a90471966379c) of 4,116 CKB across four outputs. The latter includes three winning entries submitted through the player component.

Period 2 [0x225db546…a998db](https://pudge.explorer.nervos.org/transaction/0x225db546912e32347bcbd622f30600480323c1662a83f6f66d3fd4b10ca998db) spent the previous ready output, preserved the map and brought 2,000 CKB into the next pot. Its settlement [0xed10f35b…4537e4](https://pudge.explorer.nervos.org/transaction/0xed10f35b28d3d10858b6ad89f5331ffa99f0d824bf11d4182b09aa1ae64537e4) paid 3,920 CKB to players, retained a fee of 80 CKB and carried 0 CKB forward.
