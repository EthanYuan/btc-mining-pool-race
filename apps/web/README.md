# Mining pool race player

English | [简体中文](README.zh-CN.md)

The live player opens on Testnet4 by default. Select [Testnet3](http://127.0.0.1:5173/?network=testnet3&lang=en) to use its own feed. The live page shows CKB and Bitcoin heights even without a Race deployment.

## Run locally

Use Node.js 22.12 or a later 22.x release, npm and GNU Make. On Windows use WSL. Run the first command from the repository root on first use and after lockfile changes.

```sh
make setup-js
cd apps/web
npm run playground
```

This starts Vite on the loopback interface. If no browser opens, visit the [local Playground](http://127.0.0.1:5173/?mode=playground&lang=en). Use the port printed by Vite for all local links on this page. The simulator needs no wallet, node or operator. It clears the practice session when you reload or exit. Press Ctrl+C to stop. Run `make dev` in `apps/web` to start with the network lobby instead.

## Preview a full field locally

After `make setup-js`, run this from the repository root.

```sh
npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5186 --strictPort
```

Open the [16-horse preview](http://127.0.0.1:5186/track.html?size=16&lang=en). Switch between 2, 4, 5, 6, 8, 12, 16, 24 and 32 runners. The preview uses the lobby renderer and coinbase classifier with simulated blocks. It needs no wallet or node and stays out of the production build.

1. Select Pine (#16), then **Mark mine**. Click **Next block** to see a runner surge when its scripts match. The automatic camera gives your horses priority. The live lobby matches admitted tickets to the connected lock locally for the current period.
2. Switch to **Wide** or follow a runner by number. All horses stay on one course. Choosing a horse on the live ticket moves the camera. Moving the camera alone leaves the ticket unchanged. Use fullscreen on small screens.
3. **Payout** crowns the tracked horse in the preview. **Refund** shows the pasture. **Auto** returns to racing. The live lobby uses settlement evidence for its winner. Leading the field or getting a boost cannot decide a payout.

## Production build

Run `make check` in `apps/web` for type checks, lint, tests and a production build, or `npm run build` to build directly. The default `dist/` observes chains only. For [Testnet3 v4](../../docs/testnet3-runbook.md), run `npm run build:testnet3` and deploy `build/player-testnet3-v4/` from the repository root. The production build excludes practice code, replay controls and sample data. A feed outage keeps the player on the chosen network.

An old `?mode=playground` link now opens the **live** lobby. It retains the language and selected network (Testnet3 if omitted on a practice link), and discards replay, event and account parameters. A saved practice ticket cannot become a live bet.

## Read the testnet feed

Start the [read-only feeds](../../docs/deployment.md) for the testnets you use. Vite forwards `/testnet3/v1/` to `/v1/` on port 8789 and `/v1/` to port 8787 for Testnet4. In production, forward the same paths or set a trusted public base URL for each network at build time. For example, `VITE_RACE_TESTNET3_URL=http://127.0.0.1:8789 npm run build` targets the local Testnet3 feed. Cross-origin feeds must allow requests from the player origin. These settings are public and must contain no credentials.

- The player polls `/v1/snapshot` every 20 seconds. A missing deployment, an empty pool, initial sync and a connection failure have separate states. Refresh retries a failed read. A stale feed keeps the last CKB height visible. Bitcoin has its own update status.
- Use **All races**, **In progress**, **Upcoming** or **Finished**. Search loaded cards by exact number (`#12`) or pool and period (`B2`). Select the race title on the track to see its pool ID, opening output and adjacent periods. Plans have no entry form. Submission stops 60 seconds before the cutoff. Each period uses its own terms and payout scripts. **Race card** shows admitted stakes per horse. **Ticket details** lists individual entries, states and transactions, including uncollected bets. **Next** reads an older page. A cursor invalidated by a chain change reloads the first page.
- **Trends** (`view=trends`) applies the selected period's registered scripts to the latest 24, 72 or 144 linked Bitcoin blocks. Select horses in the legend and use the arrow keys to compare ranges. A partial window shows its actual sample size. The race animation still uses at most 12 blocks.
- **Leaderboard** (`view=ranks`) includes confirmed prize and carry results across the network. Filter by opening time. Expand a row to check group scripts or the full payout lock hash. Changing a group's scripts changes its identity even if its horse number stays the same.
- **My bets** (`view=bets`) queries a public payout lock hash. Enter the CKB script hash as 0x followed by 64 hex digits. The feed receives the hash on search and refresh while this view is open. The player keeps it out of navigation links and browser storage. Clear the query or leave the view to stop looking up this lock.
- Target observations are provisional. Only CKB output records show received amounts. On a configured testnet, use Connect wallet to open the CCC picker. Select a compatible signing method, fund the displayed CKB Testnet address and review the ticket separately. Bitcoin signers must match the Bitcoin network. CKB, EVM and Nostr signers authorize CKB transactions. The same account can look up and refund eligible bets. Disconnect before switching wallets. A listed provider or installation link does not prove a successful signature. Mainnet remains read-only. It does not infer missing schedules, rankings or proof availability from practice data.

## Play a round

Choose a payout group and stake. Select **Preview bet** and then **Place simulated bet**. Step through collection, sealing, the Bitcoin commitment, the target block and settlement, or **Skip to result**. Open **My bets** to return to your practice ticket. **Play again** resets it. **Save sample slip** only saves a preview.

| Event | Pick and stake | Simulated result |
| --- | --- | --- |
| [1048](http://127.0.0.1:5173/?mode=playground&lang=en&race=1048) | Kestrel, 600 CKB | Receive 2,689.78723404 CKB. Gain 2,089.78623404 CKB after stake and network fee. |
| [1048](http://127.0.0.1:5173/?mode=playground&lang=en&race=1048) | Marlin, 300 CKB | Kestrel wins. Lose 300.001 CKB including the fee. |
| [1050](http://127.0.0.1:5173/?mode=playground&lang=en&race=1050) | Any group, 300 CKB | No group qualifies. Recover 300 CKB and pay a 0.001 CKB fee. |

Each event has a fixed simulated target block. Marlin wins event 1049. Each run starts with 10,000 simulated CKB. Only one practice round is kept at a time. The example applies [section 5.2 of the design](https://github.com/EthanYuan/btc-mining-pool-race/blob/08289ca4cc02c1bcc9a25c412623f4b6e29a316d/docs/design.zh-CN.md) in integer shannons, with a 2% fee on a paying pot including prior prizes. Practice and replay never update rankings or testnet records, sign or broadcast.

## Scripted replays

- [Event 1048](http://127.0.0.1:5173/?mode=playground&lang=en&race=1048) is period 8 of pool A. Open **Race details** and follow event 1041 to see where 39,600 CKB came from. Earlier bets are final losses and consume no places in period 8.
- [Event 1047](http://127.0.0.1:5173/?mode=playground&lang=en&race=1047) is sealed and waiting for its target block. Event 1044 shows the current-period refund when no group qualifies at the target. Upcoming events are read-only.
- [Trends](http://127.0.0.1:5173/?mode=playground&lang=en&view=trends) compares payout groups. Toggle the legend, then move the cursor or use the arrow keys to inspect a block range. [Leaderboard](http://127.0.0.1:5173/?mode=playground&lang=en&view=ranks) separates group wins, player hits and confirmed prizes.
- Select **Replay** in the header. Choose a scenario in the sidebar or use **Change scenario** on narrow screens. Each scenario opens at a key moment. Select any step, use the arrows or slider, or restart from the beginning. The URL preserves the scenario and step. Exit replay to return to the original event.
- [Watch the draw](http://127.0.0.1:5173/?mode=playground&lang=en&replay=normal&step=await-target) from the waiting step. Choose **Play steps** to advance every three seconds. Changing steps, interacting with the page or switching tabs pauses playback. Playback stops at the last step. The five segments show the following blocks already observed in the sample. A trophy appears only after a prize is settled.
- The timer follows the sample clock. The same color marks the chosen payout group in the list and slip. Enable reduced motion in your system settings to remove decorative movement and transitions.
- Compare [an operator omission](http://127.0.0.1:5173/?mode=playground&lang=en&replay=operator-offline&step=sealed), [a late bet](http://127.0.0.1:5173/?mode=playground&lang=en&replay=late&step=reconcile) and [five bets competing for three places](http://127.0.0.1:5173/?mode=playground&lang=en&replay=tie&step=sealed). See why each bet stayed out and how it can be refunded. Simulate a disconnection to freeze the last received state, then reconnect to catch up.

The countdown uses a sample clock. A scheduled event requires a confirmed opening. Addresses, transaction references and preflight checks are fixtures. Replays run separately from the leaderboard. See [section 6 of the design](https://github.com/EthanYuan/btc-mining-pool-race/blob/08289ca4cc02c1bcc9a25c412623f4b6e29a316d/docs/design.zh-CN.md).

The lobby displays **No data** when the operator has no matching report. **Sample report** opens a separate example. The simulated replay operator uses [the observer’s synthetic report](https://github.com/EthanYuan/btc-mining-pool-race/blob/e126ccab33dd6c26e4fc48c25e8d913adc6f0854/tools/omission-report/example/report.json). Two sealed periods had one missed bet out of eight expected. Late bets, same-block ties and expired periods without a seal appear separately. These numbers are for demonstration only.

## Feed selection

| Network | URL parameter | Development proxy | Public base URL at build time |
| --- | --- | --- | --- |
| Testnet3 | `?network=testnet3` | `RACE_TESTNET3_PROXY` (8789) | `VITE_RACE_TESTNET3_URL` |
| Testnet4 | `?network=testnet` or omit | `RACE_TESTNET_PROXY` (8787) | `VITE_RACE_FEED_URL` |
| Mainnet | `?network=mainnet` | `RACE_MAINNET_PROXY` (8788) | `VITE_RACE_MAINNET_URL` |
