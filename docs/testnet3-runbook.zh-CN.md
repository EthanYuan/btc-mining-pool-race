[English](testnet3-runbook.md) | 简体中文

# 运行已登记的 Testnet3 部署

[启动常驻主办方](../tools/race-operator/README.zh-CN.md) · [配置五个测试玩家](../tools/race-npc/README.zh-CN.md) · [钱包验收](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)

[v4 清单](../deployments/testnet3-v4/testnet3.json) 指向真实 CKB 测试网代码输出。[只读服务配置](../deployments/testnet3-v4/feed.testnet3.json) 从首次开局开始观察 A 至 M 共 13 个池。[主办方配置](../deployments/testnet3-v4/operator.testnet3.json) 记录首期默认参数，后续每期以链上条款为准。离线构建仍使用未配置的默认清单。

## 验证合约

| 项目 | 登记值 |
| --- | --- |
| CKB 测试网代码 | [部署交易](https://pudge.explorer.nervos.org/transaction/0x77d4c219e2b494ba9451c0ea8e1b1d1cf4f47c673835383a8b2297be3b03e911)，输出 0，高度 23,397,428 |
| CKB 脚本 | `data2`，`0x33383220e4849543156e535c9dab0605bb1aaa396d1984c881a3b91861fd0a50` |
| 二进制和代码 Cell | 126,896 字节，普通 secp 锁占用 126,957 CKB，网络费 127,360 shannons |
| Bitcoin | Testnet3，SPV 实例见清单 |

按[工具链要求](../AGENTS.md)在仓库根目录运行。可选的登记核验针对本次构建。后续构建的代码哈希有变时，需要另行核实。

```sh
make setup
make preflight
python3 scripts/check-testnet3-record.py
cargo build --locked --offline --release -p race-feed
target/release/race-feed check-config deployments/testnet3-v4/feed.testnet3.json
```

独立复核时，向受信任的 CKB 测试网节点读取交易、主链区块头和未花费的代码输出，逐字节对比 `build/preflight-testnet3/mining-pool-race`，并核对锁和双方创世块。用新证明核实当前 SPV 类型。实例变更时要重新评估。仍有活跃期依赖该代码时，不花费代码 Cell。

部署新实例时，用 `python3 scripts/preflight.py --network testnet3 --lock-args PUBLIC_LOCK_ARGS` 生成未签名配方。预留最低占用、费用和找零。本次由开池的同一主办方通过 CCC 签名部署。先检查已确认的输出，再生成新配置。[合约](../contracts/race/src/period.rs)和只读服务共用 [race-judge](../crates/race-judge/src/lib.rs)，该 Rust crate 使用 `no_std` 与 `alloc`。[SDK](../race-sdk/src/index.ts) 用 TypeScript 计算预期输出。合约独立验证证明、状态和支付。VM 对照覆盖申请退款前和等待期内的分奖、滚存、未命中六种组合。

## 运行服务和页面

```sh
target/release/race-feed serve deployments/testnet3-v4/feed.testnet3.json build/testnet3-v4.sqlite 8789
```

另开终端执行 `curl -fsS http://127.0.0.1:8789/v1/snapshot`。核对 `network`、`genesis`、`bitcoinGenesis`、部署和全部池 ID。不同网络和观察配置使用独立的 SQLite。服务读取已确认的交易历史，不持有签名密钥。待索引追上再开放下注。

在临时源码副本中用已核对的清单构建玩家页面。以下假定 SDK 和网页依赖已按上述步骤构建。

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

在显示的本地地址打开 `/?network=testnet3`。Vite 将 `/testnet3/v1/` 转发到本机服务。部署服务器时，用 HTTPS 提供生成的 `dist` 目录，将 `/testnet3/v1/` 下的 GET 请求转发到 `127.0.0.1:8789/v1/`，去掉凭据。Testnet4 的 `/v1/` 继续使用独立端口。内部服务只监听回环地址。每次发布后检查页面快照。迁移前保留上一版网页包和对应数据库。复制 SQLite 卷前先停写，监测证书续期、服务状态和两条链的高度。

## 运营与核账

1. 使用独立测试钱包。主办方需要支付代码占用、储备和手续费的 CKB，以及提交承诺用的已确认 Testnet3 UTXO。玩家的实际收款锁需要可用 CKB。UniSat 通过 Bitcoin 身份使用 OmniLock，普通 CKB 单签地址的余额另计。
2. 从选定的 Bitcoin 网络生成脚本映射，核对脚本与采样结束块。名称无法证明矿池归属。一组脚本收到目标块 coinbase 总金额至少 90% 时命中。映射在开局时锁定。
3. 按 [SDK 命令](../race-sdk/README.zh-CN.md) 准备开局、归集、封盘、承诺、结算和退款作业。按池和期号记录操作。开局等待 24 个确认。入口至少提前 60 秒停止接单，并检查剩余承诺块数。按到账时间顺序核实名单，收齐合格下注，等 CKB 中位时间满足条件再封盘。
4. 确认封盘 24 块，并核对 CKB 输出和所在块哈希。独立签署 BTCC PSBT。本次承诺最迟在 H−6 入块。到 H+5 后，获取引用同一 SPV 依赖的两份证明。按位置与收款锁核对 CKB 结算输出。发生重组后复查链上锚点。
5. 命中但无人押中的奖金滚存到原池。续开须继承条款。未命中时退本期下注，并保留历史滚存。超时申请后的等待期内仍可用证明结算。未归集的下注单独退回。网络费、主办方费用、储备和滚存单列。
6. 按所选池类型核对[独立漏收报告](../tools/omission-report/README.zh-CN.md)。Bet 上链和进入名单是两步，页面按具体下注输出检查本期名单。

## 奖池标识与续开

快照中的 `deployment.pools` 沿用监听清单的顺序，大厅按此顺序标为 A 至 G。后续只在末尾追加池 ID，避免调整顺序或删除旧项导致编号变化。字母只用于显示。链上奖池 ID 是 Race Type Script 的 args。一个主办方锁可以管理多个池。判定 Bitcoin 出块结果的收款脚本另行配置。

数据服务索引 CKB 已上链的输出，以奖池 ID 与期号归类。网页轮询快照，再按指定池和期号读取名单与下注。已结期保留在“已结束”中。主办方要消费 Ready 输出并提交新一期的开局交易才能续开。名单和滚存都为空时取消池会消费原输出，重建须用新的池 ID 并加入监听清单。

场次号由该部署的数据服务分配，用于在不同池之间搜索。重建索引时保留预告和既有编号。没有预留号的场次按开局高度排序，同高先按池 ID 再按期号排序。更换部署配置后，核对原有场次的池 ID、期号和开局输出，确认一致再切换。

## 测试证据

[阶段报告](https://github.com/EthanYuan/btc-mining-pool-race/issues/45)汇总 15 场已结束的测试，共 80 笔下注。下方列出最初八场的明细。MetaMask 和 JoyID 的签名与入围另见[钱包验收](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)。

[八场已结束的测试报告](https://github.com/EthanYuan/btc-mining-pool-race/issues/45) 包含 45 笔下注，以及按场次列出的开局、归集、承诺和最终支付。合计下注 19,700 测试 CKB，其中 10,094 用于分奖，9,400 退还玩家，206 为主办方费用。

七个池的首期分别有五名测试用户参加。开放池还由同五名用户通过 React 组件、CCC UniSat 适配器与本地测试签名提供程序提交五笔。公网浏览器读到十笔、四组、4,200 CKB。这组自动测试使用本地签名器。签名与公网数据服务独立运行。

- [页面下注](https://pudge.explorer.nervos.org/transaction/0xa0764d99489bb0fa37564004d393b72020e3cc07876da97af447e35a2e137ec6)与[归集](https://pudge.explorer.nervos.org/transaction/0x94613d7886b90a39479243d3b99bfc953113470783911fd4cdd190d51b765d31)。
- [早到者入围并退回被挤出者注额](https://pudge.explorer.nervos.org/transaction/0x17e139ec8d09c487c882ee528ead5cef51a97e19f72e23e92095320d234842ca)与[剩余四笔超时退款](https://pudge.explorer.nervos.org/transaction/0x93c468d66fb86e9c193f4a00b5bf516b823bedcff99fab1cba1a0e185f8ee45a)。
- [五笔独立退回](https://pudge.explorer.nervos.org/transaction/0x28ceec3b8960395eeb06cdfee8e847410a90d7ad836d70da0789f971bb2a7b1b)与[空期取消](https://pudge.explorer.nervos.org/transaction/0x9e854b76e1df947a54edd6be988f21a8c5032636165fba308a4da968d6093bfb)。

## 退款等待期内完成分奖的实例

五名玩家在第一期合计下注 2,100 测试 CKB。主办方封盘并提交 Bitcoin 承诺。结果截止时目标区块还未产生。申请退款后进入六小时等待期，其间取得两份证明，合约验证分奖交易后向中奖者付款。

| 操作 | 链与高度 | 交易 |
| --- | --- | --- |
| 开局 | CKB 23,397,553 | [0xff4a79e0…19d94f](https://pudge.explorer.nervos.org/transaction/0xff4a79e0f991cdb2912da0ff05ca4d3b10814971b4ced6c87bd3a22c7319d94f) |
| 下注 1 | CKB 23,397,587 | [0x9221e218…7494b4](https://pudge.explorer.nervos.org/transaction/0x9221e218e64e111e70af0b2144df0b8583bb40d08dc79660ef1ec5889f7494b4) |
| 下注 2 | CKB 23,397,587 | [0xf5b5212d…213762](https://pudge.explorer.nervos.org/transaction/0xf5b5212d75779876914a025cd36c15dccbf41851a145016703697acbe8213762) |
| 下注 3 | CKB 23,397,587 | [0xc6d2eb41…7f6017](https://pudge.explorer.nervos.org/transaction/0xc6d2eb41b47606a498fb18a895095845c9df8f46442012bd6f9a15ce6e7f6017) |
| 下注 4 | CKB 23,397,587 | [0x4b177593…be92bc](https://pudge.explorer.nervos.org/transaction/0x4b17759368b3c2e3a40acbdfc1bc4dcdcf436dd1672e56c264db370eabbe92bc) |
| 下注 5 | CKB 23,397,587 | [0xf90f2cfb…52b23c](https://pudge.explorer.nervos.org/transaction/0xf90f2cfbeec7df6a4b6eb1f88d46371b56271207b69c49b2747cf161c552b23c) |
| 归集 | CKB 23,397,594 | [0x5a6ee148…fc4738](https://pudge.explorer.nervos.org/transaction/0x5a6ee148790bfc9915fd15c8b175b633fcfd9a4ae9bb169d74c1ce0ba5fc4738) |
| 封盘 | CKB 23,397,860 | [0xd51beca7…c76727](https://pudge.explorer.nervos.org/transaction/0xd51beca75b3da5eb25cf43e68f6c6415cc6f7fabeb9db69f6eaf92bf61c76727) |
| 提交 BTCC 承诺 | BTC 5,416,121 | [d87fc0bc…33811b](https://mempool.space/testnet/tx/d87fc0bcff388e6db2e1c2a166745fdaa75de56801d7161988d8b8bca933811b) |
| 申请退款 | CKB 23,397,918 | [0xd8eac4e5…6110e3](https://pudge.explorer.nervos.org/transaction/0xd8eac4e5f2dbaf84f75522beef76ef1b43af96f1c40512274e669726bb6110e3) |
| 目标 coinbase | BTC 5,416,132 | [e38461eb…332b8c](https://mempool.space/testnet/tx/e38461eb1f461deccc091ab7bb7061e03eca0c6436f2d222455ec81da8332b8c) |
| 验证证明并分奖 | CKB 23,398,702 | [0x56ec9dd1…2c27b8](https://pudge.explorer.nervos.org/transaction/0x56ec9dd1cbe85954fa10b1493d74ec53583a64e4ed318688c0e0c1d91c2c27b8) |

目标区块 coinbase 的 43,877 聪全部付给第一组内的两个脚本。第一组合计下注 1,200 CKB。按 2% 扣除 42 CKB 费用后，三笔中奖注单按比例分得 2,058 CKB。下表组号从 1 开始，输出序号从 0 开始。

| 下注 | 组号 | 注额（CKB） | 到账（CKB） | 结算输出序号 |
| --- | --- | ---: | ---: | --- |
| 1 | 1 | 300 | 514.5 | 0 |
| 2 | 2 | 500 | 0 | — |
| 3 | 2 | 400 | 0 | — |
| 4 | 1 | 500 | 857.5 | 1 |
| 5 | 1 | 400 | 686 | 2 |

其他期次还包括未命中退还 2,300 CKB [0xb986a27e…60d66d](https://pudge.explorer.nervos.org/transaction/0xb986a27e95c2a27c198cc5bd525b35a8454391ee4989699b49e950351d60d66d)、命中组无人下注滚存 2,000 CKB [0xa91648f5…51436f](https://pudge.explorer.nervos.org/transaction/0xa91648f5528fbf3ed7148ae2a466d27c840e9e1eb5e2d7e1e9b6f2dba451436f)，以及十笔入围后向四笔中奖注单支付 4,116 CKB [0x6f3f3d22…66379c](https://pudge.explorer.nervos.org/transaction/0x6f3f3d22bc992153eccaac633fb18f65f02ebfdf6974ce29d32a90471966379c)。这四笔中有三笔通过玩家界面组件提交。

同池第二期 [0x225db546…a998db](https://pudge.explorer.nervos.org/transaction/0x225db546912e32347bcbd622f30600480323c1662a83f6f66d3fd4b10ca998db) 消费上一期的 Ready 输出，沿用原映射并带入 2,000 CKB。结算交易 [0xed10f35b…4537e4](https://pudge.explorer.nervos.org/transaction/0xed10f35b28d3d10858b6ad89f5331ffa99f0d824bf11d4182b09aa1ae64537e4) 支付玩家 3,920 CKB，主办方费用 80 CKB，剩余滚存 0 CKB。
