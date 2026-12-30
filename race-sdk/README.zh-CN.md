# Race SDK 与主办方工具

[English](README.md)

[启动常驻主办方](../tools/race-operator/README.zh-CN.md) · [配置五个测试玩家](../tools/race-npc/README.zh-CN.md) · [钱包验收](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)

在仓库根目录执行 `make setup` 和 `make preflight`。这套 TypeScript SDK 可供 Node.js 和浏览器调用。[一期交易示例](test/round.mjs)通过 CCC 构造交易，[VM 对照程序](vm-check.mjs)直接读取 Rust VM 测试的输入、输出和证明，核对六种结算情况。[主办方测试](test/operator.mjs)覆盖历史缺失、待确认、时限和重组。

## 读取网络

使用受信任的[节点配置](../docs/deployment.zh-CN.md)和独立公开清单。命令行按配置选择 Testnet3 或 Testnet4，用对应的内置清单核对两条链的创世块哈希。独立结算无需玩家服务。部署前就可以生成矿池映射，在仓库根目录使用可访问的 Esplora API 执行以下命令。

```sh
mkdir -p build
echo '{"start":3000000,"count":4,"groups":2}' > build/sample-testnet3.json
node race-sdk/race.mjs map config/feed.testnet3.example.json build/sample-testnet3.json > build/map-testnet3.json

echo '{"start":165524,"count":12,"groups":4}' > build/sample.json
node race-sdk/race.mjs map config/feed.example.json build/sample.json > build/map.json
```

第一组命令取 Testnet3 的样本，第二组取 Testnet4。若访问 Esplora 需要现有 HTTP 代理，且 Node.js 版本支持，可用 `node --use-env-proxy` 执行上述读取。开局时使用本网络生成的映射。主办方参数分别见 [Testnet3](../config/operator.testnet3.example.json) 和 [Testnet4](../config/operator.example.json)。

手动采样示例中的 `groups` 只限制该次输出。自动开局无滚存时使用最近 96 块（跳过最新两块），最多 32 匹。每块先合并同脚本的正数输出。只选至少命中一次的脚本，按命中次数降序、同分按脚本字节升序。若同一笔 coinbase 曾向该脚本和已入选脚本都支付正数金额，就跳过该脚本并继续选取，包括无人命中的区块。这不能证明共同控制，也无法识别从未共同收款的轮换地址。

一个脚本收到该块 coinbase 所有正金额输出总和的至少九成，计为一次。核对脚本、取样区间、末块哈希和 Molecule 映射哈希。名称与标签可用十六进制文本登记，标签不能证明矿池归属。人工调整分组后须重新计算哈希。

## 开局前检查矿池映射

在 SDK 构建后用上一步生成的 JSON 离线核对，也可将路径换为主办方按场次保存的映射文件。

```sh
node race-sdk/check-map.mjs build/map.json
```

命令输出组数、脚本数、`mapBytes`、`remainingBytes` 和 `poolMapHash`。生成映射时也会输出占用与剩余字节数。每期允许 2 至 32 组，脚本不能重复。4,096 字节上限按整张表的 Molecule 编码计算，包含矿池脚本、可选名称、标签和编码开销，不含 witness 标记、用户收款锁及前端马名和颜色。32 组各登记一个脚本且名称和标签为空时，P2WPKH 共占 1,988 字节，P2TR 共占 2,372 字节。

超限或文件中的哈希不匹配时命令以非零状态退出。开新映射前先精简可选名称或标签，再核对全部脚本和新哈希。工具不会静默删减脚本。沿用滚存的场次必须保留原映射。

## 准备交易

在根目录执行 `node race-sdk/race.mjs ACTION config/feed.local.json build/job.json`。省略 `--send` 时输出待补足资金、按需签名的交易草稿。outpoint 格式为 `0x<64 位小写十六进制>:0`，奖池标识是 32 字节 type args。金额与费率使用十进制字符串，CKB 金额以 shannon 计，Bitcoin 金额以聪计。主办方出资使用自己控制的无 type、空数据 secp Cell。

| 操作 | 参数与核对要点 |
| --- | --- |
| `open` | 提供 `funding`、`mapFile`（如 `build/map.json`）及 `reserveShannons`。可用 `targetHeight` 和 `schedule` 调整所选网络的排期默认值。签名前核对奖池标识和目标高度。 |
| `renew` | 另加 `pool`。带奖续期须保留原主办方和历史奖金条款。 |
| `collect`、`seal` | 提供 `pool`，归集另需出资输入。按 type 重放历史，以 CKB 链尖为准核对索引器和存活集合。每次最多归集 64 份。封盘前确认没有可处理的遗漏，并检查最近 37 块时间中位数。 |
| `commit` | 提供 `pool`、含 `previousTx` 和 `vout` 的 `inputs`、含 `script` 和 `amount` 的 `outputs` 及 `fee`。封盘达到 24 个 CKB 确认后生成 PSBT。出资人须另用 Bitcoin 钱包核对、签名并在提前量截止前广播。 |
| `settle` | 提供 `pool` 和 `proofRpc`。给出完整 `spvScript` 可向前搜索，也可用含 `height`、`index`、`txid` 的 `commitment` 指定已知交易。工具沿 CKB 输入恢复开局 witness，核对固定高度的目标区块。取证期间 Client 轮换则整组重试，包含关系由合约验证。 |
| `request`、`refund` | 提供 `pool`，核对结果截止时间及请求确认后的相对等待期。等待期内仍可结算。 |
| `refund-bet` | 提供 `bet` 的 outpoint。全部本金付给原收款 lock。 |
| `cancel`、`close` | 提供 `pool` 和 `funding`。空期和空闲池分别执行退出规则，有历史奖金时须留在池中。 |

## 部署后运营

`run` 接受 `pools` 数组，各项给出不同的在办奖池标识和上述参数。每轮按池读取存活 Round，每池最多执行一项操作，错误按池隔离。可归集、封盘、取证结算、申请或完成退款、结束空期和续期。续期需要映射和预存容量。首期用 `open` 发起，Bitcoin 承诺由出资钱包签名，需另行跟踪 PSBT 交接。

仅在已登记部署并准备好测试资金的 Testnet3 或 Testnet4 环境，`--send` 才从进程环境读取 `RACE_TESTNET_KEY`。省略 `funding` 可自动选取普通存活 Cell。签名工具核对手续费上限、签名前后交易哈希及 VM 预执行。`run --send --follow` 每 30 秒复查一次。将输出的操作记录与只读服务、[独立报告](../tools/omission-report/README.zh-CN.md)配合留存。签名权限与公开接口分开，密钥不得提交。默认清单没有合约部署和私钥。

部署后联调双方钱包、真实取证服务、PSBT 交接、结算、错过时限和独立退款，核对已确认的 CKB 输出与 VM 结果。历史或证明缺失时应排查数据源并重试，不能据此断言承诺不存在。
