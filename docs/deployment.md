English | [简体中文](deployment.zh-CN.md)

# Race network configuration

Run a read-only feed for each network you use. [Testnet3](../deployments/testnet3.json) and [Testnet4](../deployments/testnet.json) share CKB testnet but have different Bitcoin genesis blocks. Use a separate SQLite file for each. [Mainnet](../deployments/mainnet.json) is read-only. All three default manifests have `deployment: null`, so a healthy feed can show chain heights but cannot enable transactions. Use the [recorded Testnet3 v4 deployment](testnet3-runbook.md) for a configured feed and a matching player build.

## Start independent feeds

Use the [feed prerequisites](../apps/race-feed/README.md). Run these commands at the repository root. The offline checks parse the profile and local manifest, validate the deployment fields and print the index fingerprint without printing endpoint URLs. They do not open a database or query either chain.

```sh
cargo build --locked --offline -p race-feed
target/debug/race-feed check-config config/feed.testnet3.example.json
target/debug/race-feed check-config config/feed.example.json
target/debug/race-feed check-config config/feed.mainnet.example.json
mkdir -p build
```

Run each server in its own terminal. Replace `serve` with `once` and omit the port for a single network check.

```sh
target/debug/race-feed serve config/feed.testnet3.example.json build/testnet3.sqlite 8789
target/debug/race-feed serve config/feed.example.json build/testnet.sqlite 8787
target/debug/race-feed serve config/feed.mainnet.example.json build/mainnet.sqlite 8788
```

| Source | Local profile | Check |
| --- | --- | --- |
| CKB testnet and Bitcoin Testnet3 | [Testnet3 profile](../config/feed.testnet3.example.json) | [Testnet3 snapshot](http://127.0.0.1:8789/v1/snapshot) |
| CKB testnet and Bitcoin Testnet4 | [Testnet4 profile](../config/feed.example.json) | [Testnet4 snapshot](http://127.0.0.1:8787/v1/snapshot) |
| CKB mainnet and Bitcoin mainnet | [Mainnet profile](../config/feed.mainnet.example.json) | [Mainnet snapshot](http://127.0.0.1:8788/v1/snapshot) |
| [Local Playground](../apps/web/README.md#run-locally) | In-memory samples on the development server | Excluded from production builds |

Check `network`, `genesis` (CKB) and `bitcoinGenesis` against the selected manifest. Each chain reader verifies its own genesis block. Bitcoin refreshes independently. With no deployment the first successful CKB sync returns `unconfigured` and null race lists. A deployed feed with no indexed periods returns `ready` and empty lists. Keep a stale or unavailable source visible as such. Never substitute another network or a practice round.

## Public manifest

Publish a reviewed record with each deployment. The chain identifiers come from [Nervos chain parameters](https://github.com/nervosnetwork/ckb/wiki/Chains) and [Bitcoin Core chain parameters](https://github.com/bitcoin/bitcoin/blob/v29.0/src/kernel/chainparams.cpp). Keep RPC URLs and credentials out of this record.

| Field | Meaning |
| --- | --- |
| `schemaVersion`, `protocolVersion` | Manifest format 1 and Race protocol 4. |
| `compatibleFeedVersions` | Exact supported race-feed package versions. The running version must be listed. |
| `network`, `ckbGenesis`, `bitcoinGenesis` | Network name and two lowercase 32-byte hashes. Only the CKB hash has a 0x prefix. |
| `deployment` | Explicit null for chain observations only. Otherwise supply all fields below from the verified deployment. |
| `deployment.codeHash`, `deployment.hashType` | CKB type script code hash and hash type. Each watched pool supplies its own args. |
| `deployment.cellDep` | An object containing `outPoint` with `txHash` and a numeric u32 `index`, plus `depType` equal to `code` or `depGroup`. |
| `deployment.spvTypeHash` | Current SPV instance on the selected CKB network. |
| `deployment.feeCeilingShannons` | Decimal u64 string matching the deployed build's `RACE_FEE_CEILING_SHANNONS`. |

The feed checks the shape of the CellDep and fee ceiling. It cannot attest to the deployed binary or proof service. Verify those independently before using this information to build transactions. Preserve prior manifests when rotating the SPV instance. Existing rounds remain bound to their original instance.

## Local settings

Copy the chosen profile to `config/feed.local.json` for local changes. The `manifest` path resolves relative to that file. `network` must match the public record. Supply a CKB endpoint with history and indexer access in `ckbRpc`, an Esplora base URL in `bitcoinApi` and a positive opening confirmation count in `confirmations`. The examples use 24. Keep private URLs local and signing keys outside the feed.

When the manifest records a deployment, replace `watch: null` with an object containing a nonempty list of distinct `pools` and a numeric `fromBlock` no later than the first relevant CKB transaction. All CKB hashes and pool IDs are lowercase 0x-prefixed 32-byte hex. A deployment without a watch list or a watch list without a deployment fails validation.

Use a separate database when the network, genesis hashes, script identity, SPV hash, pool set or first block changes. Changing endpoint URLs or reordering pools preserves the index. The [original inline testnet profile](../apps/race-feed/testnet.json) still works with the same chain-only cache. It carries its own network fields and has no manifest version checks.

The [Testnet3](../config/operator.testnet3.example.json) and [Testnet4](../config/operator.example.json) operator examples document scheduling defaults from the [round parameters](design.zh-CN.md). The review window follows betting, the result grace period starts at the estimated target time and the refund wait starts at request confirmation. The CLI reads the policy for the selected testnet. The feed does not run an operator.

## Player boundary

Give the player a trusted API origin for each enabled network. Keep the selected network visible and separate account queries, pending outpoints and history by chain and deployment. On a switch, cancel old requests and discard the old transaction draft. Before signing, require the wallet, snapshot, live Round and registered SPV instance to agree with the selected deployment. For local replays, run `npm --prefix apps/web run playground` after `make setup-js`. Practice uses simulated funds and never initializes a live source. The default `apps/web/dist/` uses unconfigured manifests. Deploy the dedicated `build/player-testnet3-v4/` for [Testnet3 v4](testnet3-runbook.md).
