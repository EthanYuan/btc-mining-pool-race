# btc-mining-pool-race

English | [简体中文](README.zh-CN.md)

![Mining pools race along a track towards the Bitcoin block at the finish line](docs/images/banner.svg)

Bet on which mining pool mines a given Bitcoin block. Stakes and payouts happen on CKB.

Nobody reports the result. A CKB contract reads the target block's coinbase from an SPV proof, decides which option won, and pays everyone in that same transaction. If the operator goes offline after collecting at least one bet, anyone can finish the round.

> **Status: proof of concept, testnet only, no code yet.**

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
- **Bets that never made the list** are refunded by their own clocks, not the round's. Each bet records two times when it is created: a refund time, from which the bettor can take the bet back in full, and a later time from which anyone can do that on the bettor's behalf. A bet is eligible for the list only if its refund time is no earlier than the sealing time, and the page sets the later time to the result deadline.
- **Bets the operator left out get compensation on top, under conditions.** The bet itself must be eligible, and either the list still has room or the bet is older than the last entry on the list. The claim pays back the bet's full amount plus a fixed sum from the operator's deposit, for as long as the deposit lasts. It opens at the sealing time and stays open for at least 60 minutes, during which the round cannot be settled. It closes once the round is settled, enters the refund wait, or is cancelled as an empty round. After that, and for bets that do not qualify, only the plain refund remains.
- **A sealed round that never gets its proofs** is refunded in two transactions, and anyone can send both. Once the round's result deadline has passed, someone requests a full-round refund. The waiting period runs from the moment that request confirms. Once it has passed, the refund transaction can be sent, and it returns every stake. The end of the wait only opens the refund: until the refund transaction confirms, the round can still be settled with valid proofs.

## Limits you should know

- **On testnet the result can be manipulated.** Mining a testnet block costs almost nothing, so anyone can mine the target block themselves. This proof of concept validates the flow: collecting, sealing, fetching proofs and settling.
- **A round holds at most 2,000 bets.** The cap comes from transaction size.
- **Only registered payout addresses count.** An option wins on the combined amount paid to all the addresses registered for it. Paying part of the reward elsewhere does not void a round, as long as one option's addresses still receive at least 90%. The round has no result when none does, for example when a pool has moved to an unregistered address or pays miners directly. Every stake is then refunded.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): data structures, the rules for each transaction, what each rule stops, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Checks available in this branch

Run `make setup` once and `make check` offline.

| Change | Check |
|---|---|
| Open a pool and cancel or renew an empty round | `make check` |
| Return an uncollected bet to its recorded payout lock | `make check` |
| Classify Bitcoin coinbase tags and calculate exact payouts | `make check` |
| Collect eligible bets and refund displaced entries | `make check` |
| Seal a nonempty roster at its configured deadline | `make check` |
| Settle a sealed round against the committed Bitcoin block | `make check` |
| Open a timed refund window and accept a late valid proof | `make check` |
| Measure a full roster for all four round exits in CKB-VM | `make check` |
| Check whether a confirmed bet was omitted from the roster | `make check` |
| Show the evidence behind each admission decision | `make check` |
| Index player history and reversible checkpoints in SQLite | `make check` |
| Follow canonical CKB rounds through restarts and forks | `make check` |
| Read provisional Bitcoin results from the target coinbase | `make check` |
| Serve read-only round snapshots and personal bet history | `make check` |
| Separate deployment records from node and cache profiles | `make check` |
| Build opening, bet and refund transactions with CCC | `make check` |
| Select eligible bets and construct ordered collection transactions | `make check` |
| Build seal, refund and renewal transactions from a live roster | `make check` |
| Build Bitcoin seals and replay settlement bytes against CKB-VM | `make check` |
| Recover the opening and verify canonical chain data before signing | `make check` |
| Select the next safe action for each independent pool | `make check` |
| Run the operator from verified network and pool settings | `make check` |
| Read the selected network through a pinned player feed | `make check` |
| Play recorded rounds from an isolated sample source | `make check` |
| Explain pool rules and evidence in English and Chinese | `make check` |
| Place and replay a simulated bet in Playground | `make check` |
| Render pool standings, round evidence and observer notices | `make check` |
| Show stake checks, personal bets and player rankings | `make check` |
| Switch between live rounds and replay controls | `make check` |
| Browse network rounds, paged rosters and payouts by lock | `make check` |
| Connect the player to its chosen source and test isolation | `make check` |
| Enable testnet bets and refunds only for a verified live deployment | `make check` |
