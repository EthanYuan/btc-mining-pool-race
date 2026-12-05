# btc-mining-pool-race

English | [简体中文](README.zh-CN.md)

![Mining pools race along a track towards the Bitcoin block at the finish line](docs/images/banner.svg)

Bet on which mining pool mines a given Bitcoin block. Stakes and payouts happen on CKB.

Nobody reports the result. A CKB contract reads the target block's coinbase from an SPV proof, decides which option won, and pays everyone in that same transaction. If the operator goes offline after collecting at least one bet, anyone can finish the round.

> **Testnet PoC. Opening, cancellation, betting and individual refunds run in CKB-VM.**

## How a round works

![Diagram of a round: open, bet, collect and seal on CKB; a Bitcoin transaction commits to the sealed round before block H; two SPV proofs settle the round on CKB.](docs/images/overview.svg)

1. **Open.** The operator posts a deposit and fixes the round's parameters: the target block height H, the options, the deadlines and its fee rate. Each option is a set of Bitcoin payout addresses.
2. **Bet.** A player picks an option and stakes CKB. A bet can enter the list only if the block that created it is timestamped at or before the betting deadline.
3. **Collect.** Until the collection deadline, only the operator can collect bets into the list. From then until the round is sealed, anyone can add eligible bets the operator missed, provided the list already holds at least one bet.
4. **Seal.** Once the sealing time has passed, anyone can send the sealing transaction, again provided the list is not empty. The list is frozen when that transaction confirms, not at the sealing time itself.
5. **Record it on Bitcoin.** Anyone can send a Bitcoin transaction that commits to the sealed round. Wait until the sealing transaction has 24 CKB confirmations before sending it: the commitment includes the hash of the CKB block that sealed the round, so it stops matching if that block is reorganised. If that happens, a new commitment for the new block hash still counts when it is mined in time; when it is too late, the round goes to the full-round refund. The Bitcoin transaction must be mined at least `lead_blocks` blocks before H. Each round sets this number, and the contract requires at least 6. This proves the list was fixed before the result existed.
6. **Settle.** Anyone can settle with two SPV proofs. No signature from the operator or the players is needed; the person settling signs only for a fee input of their own, if they add one. Both proofs must verify against the same client cell, and that cell must belong to the SPV instance fixed when the round was opened. Settlement opens once two conditions hold: the round's earliest settlement time has passed, and H has as many blocks on top as the round requires. The contract then reads the coinbase of H:
   - **An option wins** when its addresses receive at least 90% of the total value of the coinbase outputs. The winners split the pot in proportion to their stakes.
   - **Every stake is refunded** when no option reaches 90%, when the coinbase outputs add up to zero, or when nobody bet on the winning option.
   - **The operator takes its fee** only when there are winners and its deposit was never drawn on during the round.

**When you learn the result.** The moment block H is mined, pages and tools notify the players of two things, both marked as provisional: which option the block hit, and what happens to the money in this round. The two can differ. If the block hits an option that nobody on the sealed list bet on, the first says that option and the second says every stake is refunded. The first comes from the same judging library the contract uses. The second also needs the sealed list and the round's own conditions. The money moves later, at settlement. Players are notified again whenever either part changes, for example when H is reorganised out. Two cases are spelled out. If the coinbase of H is very large, no expected prizes are shown: when it is certain that no settlement can fit within the transaction pool's size limit, the money part says a regular settlement cannot be submitted and the round will be refunded in full; while that is still uncertain, it says the size is still to be checked and is updated once the proofs are in hand. Once a round has been settled, the money part reports what was actually paid on CKB; if H is reorganised out after that, only the block result is updated.

## If the operator goes away

Every player's money still has a way out, and none of it needs the operator's signature:

- **If the operator collected at least one bet and then went offline**, anyone can add the bets it missed, seal the round, send the Bitcoin transaction and settle.
- **If the operator collected nothing**, the round never runs. Nobody else can add bets to an empty list or seal it. Players take their bets back, with compensation where it applies. After the result deadline the operator can cancel the empty round, and the compensation ends with it.
- **Bets that never made the list** are refunded by their own clocks, not the round's. Each bet records two times when it is created: a refund time, from which the bettor can authorize its return, and a later time from which anyone can do that on the bettor's behalf. A bet is eligible for the list only if its refund time is no earlier than the sealing time, and the page sets the later time to the result deadline. Each refunded bet pays its recorded lock at least its full capacity less the contract fee ceiling.
- **Bets the operator left out get compensation on top, under conditions.** The bet itself must be eligible, and either the list still has room or the bet is older than the last entry on the list. The claim pays back the bet's full amount plus a fixed sum from the operator's deposit, for as long as the deposit lasts. It opens at the sealing time and stays open for at least 60 minutes, during which the round cannot be settled. It closes once the round is settled, enters the refund wait, or is cancelled as an empty round. After that, and for bets that do not qualify, only the plain refund remains.
- **A sealed round that never gets its proofs** is refunded in two transactions, and anyone can send both. Once the round's result deadline has passed, someone requests a full-round refund. The waiting period runs from the moment that request confirms. Once it has passed, the refund transaction can be sent, and it returns every stake. The end of the wait only opens the refund: until the refund transaction confirms, the round can still be settled with valid proofs.

## Limits you should know

- **On testnet the result can be manipulated.** Mining a testnet block costs almost nothing, so anyone can mine the target block themselves. This proof of concept validates the flow: collecting, sealing, fetching proofs and settling.
- **A round holds at most 2,000 bets.** The cap comes from transaction size.
- **Only registered payout addresses count.** An option wins on the combined amount paid to all the addresses registered for it. Paying part of the reward elsewhere does not void a round, as long as one option's addresses still receive at least 90%. The round has no result when none does, for example when a pool has moved to an unregistered address or pays miners directly. Every stake is then refunded.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): data structures, the rules for each transaction, what each rule stops, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Progress

| Milestone | Status |
| --- | --- |
| Contracts run a full round in the test environment | Opening, cancellation, betting and individual refunds pass in CKB-VM. Coinbase judging passes an offline mainnet replay. |
| Command line runs a full round on testnet | Not started |
| Operator backend | Not started |
| Player page | Not started |

## Contract checks

Install stable Rust with rustfmt, Clippy and the RISC-V target. Fetch the locked dependencies once, then run the offline CKB-VM tests.

```sh
rustup toolchain install stable --profile minimal --component rustfmt,clippy --target riscv64imac-unknown-none-elf
cargo +stable fetch --locked
RUSTUP_TOOLCHAIN=stable make check
```

The round type and proxy lock share one binary. For version 1, the round ID hashes the first input's serialized previous outpoint followed by the round's absolute output index as a little-endian `u64`. The open witness carries the PoolMap variant in the corresponding output's witness. The operator authorizes opening, and another account can supply the deposit. Cancellation consumes the same empty Open round at or after its result deadline and requires an operator input. The VM tests include the complete deposit return.

The contract uses `race-judge` to validate the pool map when a round opens. The same library reads the coinbase with `btc-tx` and adds up the satoshis paid to every registered script for each option. The offline replay uses two fixed options. The first two blocks pay different registered options, and the third pays neither. The fixtures come from mainnet blocks [840,000](https://blockstream.info/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5), [840,001](https://blockstream.info/block/00000000000000000001b48a75d5a3077913f3f441eb7e08c13c43f768db2463) and [840,002](https://blockstream.info/block/00000000000000000002c0cc73626b56fb3ee1ce605b0ce125cc4fb58775a0a9).

The PoC test build sets the contract fee ceiling to 1,000,000 shannons (0.01 CKB). A deployment selects its ceiling at build time using `RACE_FEE_CEILING_SHANNONS` and records it with the deployed script.

## Planned layout

The contract, its Molecule schema and VM integration tests are in `contracts/race/`.

```txt
contracts/race/      The contract; data definitions live here to begin with
crates/race-judge/   Judging: pool mapping and the 90% rule
crates/race-sdk/     Transaction building
apps/                Operator backend and settlement command line; later the player page
deployments/         Deployment info: networks, contract addresses, SPV instance
```

## Dependencies

[`btc-ckb-kit`](https://github.com/EthanYuan/btc-ckb-kit): the shared kit that lets a CKB contract verify Bitcoin transactions.

## License

[MIT](LICENSE)
