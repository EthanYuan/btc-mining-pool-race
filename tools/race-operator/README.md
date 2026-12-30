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

Each Ready pool can renew without a global interval. Legacy `intervalSeconds` is ignored. The default limit is 12 unresolved events. Each pass submits at most one opening, preferring the oldest Ready pool. A deferred pool yields to other Ready pools on the next pass. After submission, wait for inclusion and output verification before opening another pool. Entry still requires 24 CKB opening confirmations.

The default entry window is 110 minutes followed by 20 minutes for review. Choose the first target at least 38 Bitcoin blocks ahead and above the previous target for that pool, skipping heights reserved by unresolved periods. Commit by H−6 inclusive and verify the result at H+5. Rapid blocks, low funds or no reusable pool can still delay opening. Check free commitment slots and the unresolved limit before upgrading because faster openings increase funding demand.

## 4. Operations and recovery

The Testnet3 worker uses the feed's Bitcoin API first and the HTTPS origins in `policy.json` → `bitcoinFallbacks` next. The shipped fallback is [mempool.space](https://mempool.space/testnet/docs/api/rest). Use distinct hosts that support the [Esplora API](https://github.com/Blockstream/esplora/blob/master/API.md). Keep at least one fallback. An optional `recoveryBlockApi` can prefer a configured origin for historical blocks. Every provider must match the configured genesis before receiving wallet queries or signed transactions.

If a read stalls or fails, the next provider can serve it. A broadcast retry relays identical bytes and must return the expected txid. Before retiring an absent transaction, two sources must report it missing and all its inputs unspent. Before refunding after a negative scan, two sources must agree on the cutoff block. Conflicting evidence defers the decision. With only two sources, one outage can delay these checks. The browser feed and CKB proof provider have separate settings.


Keep the opening probe, seal and submission receipts. A new submission records the signed transaction in the private state directory before broadcast. During the window the worker can retry those exact bytes after three minutes if the transaction is missing and every input is still confirmed and unspent. Legacy receipts without signed bytes wait for reconciliation.

After a seal moves to another block, or when a commitment is missing at the cutoff, the worker checks the canonical seal and searches back to the verified SPV checkpoint from the opening probe. It scans at most five heights per pass and resumes from `rN-scan.json`. A changed anchor invalidates the checkpoint. A third-party match goes to settlement. A partial scan defers the decision. An expired receipt with returned inputs moves to `rN-retired-<txid>.json` after verification. The refund clock starts when the request confirms. Check `rN-advance.log`, the deadline warnings and the latest free and reserved counts if openings fall behind.


- Check `status.json`, `balance.json`, `rN-*.json` and the logs against openings, rosters, commitment heights, payouts and refunds. A valid proof can still settle during the refund delay. For an empty round, missing map or uncertain submission, inspect the chain and use the SDK recovery commands.
- In the working directory, `touch STOP-OPEN` suspends renewals, test bets and faucet requests while existing events continue. Use `touch PAUSE` to pause subsequent actions or `touch STOP-WORKER` to exit the loop. In-flight transactions may complete. Keep receipts and back up the entire state directory after stopping. Reconcile on-chain state, move the relevant marker aside and resume in the same directory.
- `freeFaucet` defaults to false. If enabled, a player below 735 test CKB or an operator with fewer than three free BTC commitments can request free funds at most once per address per 24 hours. Credit only confirmed balances. Challenges require manual attention.
- For mainnet, copy [mainnet.example.json](mainnet.example.json) to policy.json in an independent empty directory and run `node "$ROOT/tools/race-operator/start.mjs" --check`. Only configuration validation is available. Signing, players and faucets are disabled.
