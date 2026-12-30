English | [简体中文](README.zh-CN.md)

# Race player feed

Run a read-only local API for a Race v4 deployment. It follows CKB transactions, including spent Bets, and reads the Bitcoin coinbase at the configured target height. No player registration, wallet keys or database server are required. The process cannot sign or broadcast a transaction.

## Start locally

Use stable Rust, a C compiler for the bundled SQLite library and curl with HTTPS support. Run these commands at the repository root.

```sh
cargo fetch --locked
mkdir -p build
cargo build --release --locked --offline -p race-feed
target/release/race-feed check-config config/feed.example.json
target/release/race-feed serve config/feed.example.json build/chain-only.sqlite 8787
```

Open [the snapshot](http://127.0.0.1:8787/v1/snapshot). The [profile](../../config/feed.example.json) selects the [CKB testnet and Bitcoin Testnet4 manifest](../../deployments/testnet.json). A successful read with no deployment returns `status: "unconfigured"`, `lobby: null` and `rounds: null`. Bitcoin may still be loading. For [Testnet3](../../config/feed.testnet3.example.json) use `config/feed.testnet3.example.json`, `build/testnet3.sqlite` and port `8789` instead. Run `make e2e` for one read on each testnet. Cargo's offline flag applies to package resolution. The running program contacts the configured endpoints.

See [network configuration](../../docs/deployment.md) to run mainnet alongside testnet, configure a deployed contract and watch list, or rotate an SPV instance. The [original inline profile](testnet.json) remains supported. The service checks the selected chains and exact scripts. It cannot discover omitted pools or independently prove that a provider returned every transaction.

The HTTP listener binds to IPv4 loopback. Plain GET requests from a localhost or 127.0.0.1 origin are allowed. Poll the snapshot for updates. CKB and Bitcoin refresh independently, with 20 and 60 seconds between completed attempts.

The Testnet3 profile tries Blockstream first, then mempool.space. Set `bitcoinFallbacks` to an ordered list of additional Esplora base URLs. Omit it for a single source. On failure the feed retries the observation from the start and checks the Bitcoin genesis on each provider. If all providers fail, a cached tip stays stale.

For Testnet3 the feed requests a raw block by hash and checks its header hash and transaction Merkle root before reading the coinbase. When the raw block is unavailable, it can still check the first transaction by ID. A missing Esplora resource (HTTP 404) gets up to two short retries. Each history update follows parent hashes back to a cached block or the 144-block limit. The initial preview still loads 12 blocks.

## Connect a player

Use the wallet's full payout script hash, computed with the standard CKB script hash. The query is public. The server can see which hash is requested. A wallet with multiple payout scripts can query each hash separately and merge by outpoint. Pending broadcasts stay with the wallet or browser until indexed. When the signed transaction appears, reconcile each Bet by its transaction hash and decimal output index. Keep practice records separate.

| GET | Result |
| --- | --- |
| `/v1/snapshot` | Network, CKB checkpoint, last Bitcoin block, all active pools in `lobby`, and the first page of indexed periods in `rounds`. `account` stays null. |
| `/v1/trends` | Up to 144 linked Bitcoin blocks, newest first. The background worker fills the window in batches. Only a history matching the current tip is published. The lobby snapshot keeps at most 12. |
| `/v1/rankings?days=7` | Confirmed periods by opening time over the past 1, 7 or 30 days at one CKB checkpoint. Omit days for all periods. Group wins include carries. Player counts use admitted bets and distinct periods by payout lock. Prize totals are decimal shannons from winning outputs only. |
| `/v1/rounds?limit=20` | Periods ordered by opening height, most recent first, including active periods. Use `phase` to separate history. |
| `/v1/round?pool=0x…&period=1` | One period with the ordered roster of Bet outpoints. Each period preserves its own mapping, terms and opening reference. |
| `/v1/bets?lockHash=0x…&limit=20` | A player's indexed Bets across the configured pools, including independent refunds, ordered by creation height and row ID, newest first. |
| `/v1/bets?pool=0x…&period=1` | All indexed Bets for the period. Join to the roster by outpoint. Independent Bets can exist before an opening. |
| `/v1/target?pool=0x…&period=1` | The observed coinbase at H, output scripts, group amounts and blocks above H. Before H, `target` is null. A provisional hit, a verified CKB payment and a missing observation have separate representations. |

For a nonempty example, [example.json](example.json) contains exact request paths and responses from the offline tests. The CKB events are synthetic. The Bitcoin transaction is the mined coinbase from mainnet height 840,000. The live server never loads this file.

- Page through `items` using the same query plus `&cursor=<nextCursor>` until the cursor is null. The default page size is 20, the maximum is 100. Each cursor pins the scope and CKB checkpoint. On HTTP 409 start again from the first page. Retain the latest observed height while handling an error.
- A configured deployment with no indexed races returns `ready` and empty arrays. A failed refresh can return `stale` with the last checked height. HTTP 503 indicates missing deployment, catch-up or unavailable evidence. The Bitcoin substatus is independent. Treat every response as read-only. Never substitute example data after a failed request.
- Amounts in shannons, amounts in satoshis and period numbers are decimal strings. Preserve them as integers. CKB timestamps ending in `Ms` use milliseconds. Other times use UNIX seconds. The snapshot clock is local. Refund eligibility for an unspent Bet uses the median of the CKB header window. `openingConfirmations` counts the opening block. A collection leaves the original confirmation count intact.
- A Bet starts as `locked` without a known opening, or `queued` if eligible. A known exclusion is `excluded`. An unspent Bet at its deadline becomes `returnable`. Recorded transitions can produce `included`, `displaced`, `returned`, `won`, `lost` or `rolled`. The latest transition identifies the transaction and any actual output and payment. A null paid amount represents no observed payment. The player view must distinguish spendable refunds from completed transfers.
- The Bitcoin provider supplies position zero and the block hash. The reader checks genesis, height, transaction ID, coinbase shape and the registered mapping. It reports only a provisional observation. The feed does not verify SPV proofs, finalize funds from Bitcoin data, assign planned event numbers, estimate wallet fees or authorize betting. Confirmed payouts use CKB transaction outputs. The settlement reader is exercised against fixtures pending a deployed full round.

## SQLite and recovery

[The schema](schema.sql) runs on first open. Use one writer per file. Readers open read-only connections. SQLite can create temporary WAL and shared-memory files beside the main file. Keep the directory writable. To rebuild, stop the process and use a fresh filename with the same trusted configuration.

| Table | Contents and lookup |
| --- | --- |
| `identity` | Fingerprint of both networks, the contract, SPV instance, starting height and sorted pool IDs. No RPC credentials or player account table. |
| `checkpoints` | CKB height, hash, header time and median time. An accepted batch publishes its data and checkpoint in the same transaction. |
| `periods` | One opening per pool and period. The internal row ID only breaks ties in pagination. |
| `versions` | State at each changed checkpoint, including the opening map, ordered roster, amounts and confirmed settlement reference. |
| `bets` | Unique outpoint, pool, period, birth block, payout script, choice, stake and expiry. Composite indexes support direct page seeks by lock hash or period. |
| `changes` | Append-only Bet transitions on the current branch. An index by Bet and height resolves the latest state at a page's checkpoint. |

A poll checks genesis and indexer progress, then compares the saved hash with the canonical header. No new blocks means no transaction scan. Otherwise the next query starts at the saved height plus one. Batches span at most 2,048 blocks and use paginated exact-type history. A fork rolls back to the newest matching saved checkpoint. Only the affected suffix is replayed. Without a matching checkpoint the reader starts at the configured first block. Inconsistent responses abort the batch. The Bitcoin observation is refreshed independently and cannot undo CKB payments.

## Check and measure

```sh
make check
RACE_BENCH_DB="$PWD/build/size-run.sqlite" cargo test --release --locked --offline -p race-feed profile_player_history -- --ignored --nocapture
```

Choose an unused filename. The optional disk test creates up to one million synthetic Bets, one inclusion record each, and a checkpoint every 2,000 records. One lock owns 10% of the Bets. It measures inserts and 201 warm reads of the newest and a deep 20-item page, including JSON serialization. It excludes node downloads, full period and roster history, HTTP latency, simultaneous readers and browser rendering. These results help size a local index. Deployment capacity requires separate measurements.

## Event registration

Register announcements in the deployment database. The examples use local operator variables. HTTP remains read-only. Cancellation only withdraws an announcement that has no observed opening.

```sh
race-feed plan "$PROFILE" "$CACHE" "$POOL_ID" "$PERIOD" "$OPENS_UNIX" "$TARGET_HEIGHT"
race-feed cancel-plan "$PROFILE" "$CACHE" "$POOL_ID" "$PERIOD"
```

The `plans` array on `/v1/snapshot` contains scheduled start seconds (`opens`), target height (`height`), pool ID, period and `event`. Retrying the same terms returns the same number. Cancellation reserves it. The observed opening supersedes the plan. The same number appears in `lobby`, `rounds` and `/v1/round`. Check funds against the pool ID, period and opening outpoint.

First upgrade assigns existing periods in opening height and insertion order. Rewinds mark orphaned entries in `opening_log` and retain the number for replacement openings. Keep a SQLite online backup of the database. Replaying the chain alone cannot restore withdrawn announcements or the original reservation order. Preserve watch order to retain pool letters.

### Rebuilding event numbers

At each checkpoint the feed collects openings from all pools and assigns unreserved event numbers in CKB opening height order. Ties use ascending pool ID and numeric period. Existing numbers and reservations survive. A chain scan alone cannot reproduce announcements, cancellations or reorg history. Back up the index before switching databases and compare pool ID, period and opening outpoint for each event.
