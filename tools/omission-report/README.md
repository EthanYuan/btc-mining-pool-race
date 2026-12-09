English | [简体中文](README.zh-CN.md)

# Independent Race omission report

How many eligible Bet cells should have made a confirmed roster but did not? An observer can answer that question from a CKB node and its indexer. No operator API, wallet, signature or Bitcoin transaction is needed to run this tool. It cannot change the roster, move funds or trigger a refund.

The reader targets the [Race v4 design](https://github.com/EthanYuan/btc-mining-pool-race/pull/1) and its [independent Bet format](https://github.com/EthanYuan/btc-mining-pool-race/pull/3). The checked-in [HTML](example/index.html), [counts](example/report.json) and [evidence](example/evidence.json) are synthetic. Download the directory and open `index.html` to see the bilingual report offline.

Use **EN** in the header to switch from Chinese to English. **Inspect omissions** groups missing bets across rounds. Select a round to inspect its bets, then expand a row to see the CKB block and full transaction outpoint. **Chain records** shows the pool, opening and first seal. The operator and snapshot controls identify the data source. **Download** provides both JSON files.

Each block in a small report represents one expected place. The diagram shows counts, not bet order. Above ten places the report switches to a proportional bar. The page works without JavaScript or external assets in modern browsers with native popover support.

## Reproduce the example

Use stable Rust with rustfmt and Clippy, plus Make. Each invocation needs a new output directory. Once dependencies are cached, the checks, example and replay run offline.

```sh
cd tools/omission-report
cargo +stable fetch --locked
make check
make example OUT=local-sample
cargo run --locked --offline -- replay example/evidence.json local-replay
diff -r example local-replay
```

The first period missed one of five expected bets. In the second, five bets at the same height competed for three places and three got in. The combined rate is **1 / 8 = 12.5%**. A later refund leaves the first omission on record. One late bet, two tied exclusions and a third period that passed its deadline without sealing are reported separately.

## Observe a deployment

Use a node with CKB JSON-RPC, transaction history, batch requests and the CKB indexer enabled. Live mode also requires `curl` with `--retry-all-errors`. Make a local `deployment.json` from trusted deployment records. Replace all placeholders, the endpoint and the example hash type. Each item is the exact pool type script. Choose one network and one operator lock hash per report. The default confirmation count is 24, including the anchor block.

```json
{
  "rpc": "http://127.0.0.1:8114",
  "genesis": "0x<32-byte network genesis hash>",
  "confirmations": 24,
  "pools": [
    {
      "code_hash": "0x<32-byte deployed Race code hash>",
      "hash_type": "data2",
      "args": "0x<32-byte pool ID>"
    }
  ]
}
```

```sh
cargo run --locked --offline -- live deployment.json report-001
```

Cargo's offline flag disables package downloads. Live mode still contacts the selected CKB endpoint. It scans paginated type-script history, including spent bets, up to a pinned height. It retrieves matching transactions and headers and checks indexer progress and the anchor before and after reading. A detected gap, wrong network, unsupported layout or inconsistent roster stops publication. Retry after synchronization or rebuild from the canonical chain after a reorganization.

## Read and verify the result

1. Follow each pool from its opening. Identify bets by outpoint, apply the period, height, timestamp, choice, stake and refund conditions, replay collection and displacement, and compare with the first sealed roster.
2. Allocate the available places to eligible bets in ascending order of creation height. For each height add the positive difference between allocated and included counts. Later entries cannot hide earlier gaps. A tie at the boundary can identify the size of a gap without identifying a specific excluded player. The displayed stake range bounds the amount involved, not a loss.
3. Divide total missing places by the sum of `min(eligible, cap)` over confirmed sealed periods. An empty denominator displays **No data** and yields JSON `null`. Check pending and overdue unsealed counts alongside this percentage. A later payout, rollover or refund does not change the record.

Publish the three output files together. Keep RPC credentials and the local deployment file private. Evidence includes public transaction fields and may expose payout scripts. Review the pool list, genesis, anchor, sample size and operator hash. Replay checks arithmetic and history consistency against the supplied evidence. It cannot establish that an indexer returned every bet, that all pools were supplied, or that an omission was intentional. Rebuild through an independent node to check coverage. A new operator lock starts a separate record.
