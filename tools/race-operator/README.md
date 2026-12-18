# Start the Testnet3 operator

[简体中文](README.zh-CN.md) · [Deployment and first period](../../docs/testnet3-runbook.md) · [Manual transactions](../../race-sdk/README.md) · [Test players](../race-npc/README.md)

The worker renews Ready pools controlled by its operator, collects entries, seals the roster, commits on Bitcoin, checks proofs and settles. It has no listening port. Run the web player and read-only feed separately. Use the SDK for the first opening and keep each registered map and receipt.

The [script selection rules](../../race-sdk/README.md) admit up to 32 horses. An incomplete sample, reorg during sampling, fewer than two eligible scripts or a map larger than 4,096 bytes defers the opening. There is no fallback to an old list. Each period records the sample range, ending hash, map and map hash.

## 1. Build from the repository root

Use Bash on Linux or WSL with Node.js 22.22, Rust and the RISC-V toolchain required by the repository. Keep ROOT and RUN in the same shell. The v4 example follows public pools. Only their operator can renew them. For another deployment, supply your verified manifest and feed profile.

```bash
set -eu
ROOT="$PWD"
make setup
make preflight
node tools/race-operator/setup.mjs
RUN="$HOME/.local/state/race-testnet3"
install -d -m 700 "$RUN"
cp -n tools/race-operator/testnet3.example.json "$RUN/policy.json"
cp -n deployments/testnet3-v4/{testnet3,feed.testnet3}.json "$RUN/"
```

## 2. Prepare the working directory

| File | Contents |
| --- | --- |
| [policy.json](testnet3.example.json) | A and B in targets identify the first two entries in feed.watch.pools. Each value names its last global event. Set firstJob to the next global event assigned by the lobby. The numbers 1, 2 and 3 illustrate the sequence. |
| testnet3.json and feed.testnet3.json | Supply the deployment and the same pool order used by the feed. Startup checks network, genesis blocks and pinned endpoints. Import also verifies the code output and operator lock. |
| map-A.json and map-B.json | Provide the exact map and poolMapHash registered in each previous period. Retain the original generated records. Labels alone cannot reconstruct them. |
| coinbase-window.json | Generated automatically. On each renewal without carry, rank the 96 blocks from tip minus 97 through tip minus 2. Verify the cached end hash before reuse. A carry retains the previous map and seat limit. |
| npc.json | Optional. Follow the [test player guide](../race-npc/README.md), configure five distinct lock hashes, then set npc to true in policy.json. Players default to off. |

Point `CREDENTIALS_DIRECTORY` at a protected directory outside the repository, or have a service manager mount it at startup. Supply `operator.key` and, when players are enabled, `player1.key` through `player5.key`. Each file contains 32 raw bytes and is readable only by its owner. Use dedicated test accounts. Keep credentials out of JSON, arguments, images and logs.

## 3. Verify and start

Import once into fresh state. Each target must be a Ready output belonging to this operator. When restoring existing state, skip init and use check. Neither command broadcasts.

```bash
cd "$RUN"
node "$ROOT/tools/race-operator/start.mjs" --init
node "$ROOT/tools/race-operator/start.mjs" --check
```

Confirm the active events, next event number, Bitcoin height and free commitment slots. The operator needs one plain cell above 1,500 test CKB. Renewal preserves 1,200 CKB plus carry. Each commitment keeps at least 295 test satoshis in change. The worker prefers one confirmed input (160 sats). If none suffices, it tries up to four confirmed operator P2WPKH inputs in descending value order, adding 69 sats per additional input (229, 298 or 367 sats total). It checks the final signed size against a minimum of one sat/vB. No standalone sweep is required. Free slots project sequential reuse of confirmed change after reserving outstanding jobs. They do not imply that all commitments can be broadcast at once. Each new receipt records every spent outpoint in `inputs`. The worker also reads older single-`input` receipts. Each CKB fee is capped at 0.01 test CKB. With players enabled, each needs at least 425 test CKB.

The next command signs and broadcasts continuously on testnet. Run a single worker per state directory. Stop older scripts and keep all other copies offline.

```bash
cd "$RUN"
node "$ROOT/tools/race-operator/start.mjs" --run-testnet3
```

Defaults allow up to 12 unresolved events. Openings are at least 80 minutes apart with a 110-minute entry window and 20 minutes for review. Wait for 24 CKB opening confirmations. The target is at least 38 Bitcoin blocks ahead. Commit by H−6 inclusive and verify the result at H+5. A burst of blocks, low funds, lack of reusable pools or unavailable proofs can delay renewals.

## 4. Operations and recovery

- Check `status.json`, `balance.json`, `rN-*.json` and the logs against openings, rosters, commitment heights, payouts and refunds. A valid proof can still settle during the refund delay. For an empty round, missing map or uncertain submission, inspect the chain and use the SDK recovery commands.
- In the working directory, `touch STOP-OPEN` suspends renewals, test bets and faucet requests while existing events continue. Use `touch PAUSE` to pause subsequent actions or `touch STOP-WORKER` to exit the loop. In-flight transactions may complete. Keep receipts and back up the entire state directory after stopping. Reconcile on-chain state, move the relevant marker aside and resume in the same directory.
- `freeFaucet` defaults to false. If enabled, a player below 735 test CKB or an operator with fewer than three free BTC commitments can request free funds at most once per address per 24 hours. Credit only confirmed balances. Challenges require manual attention.
- For mainnet, copy [mainnet.example.json](mainnet.example.json) to policy.json in an independent empty directory and run `node "$ROOT/tools/race-operator/start.mjs" --check`. Only configuration validation is available. Signing, players and faucets are disabled.
