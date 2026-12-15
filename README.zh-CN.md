# btc-mining-pool-race

[English](README.md) | 简体中文

![几个矿池沿着跑道冲向终点的 Bitcoin 区块](docs/images/banner.svg)

猜哪个登记收款组会在 Bitcoin 指定高度 H 收到正数 coinbase 输出总额的至少九成。只看这一块。名字和标签只作参考，实际收款脚本决定结果。

> **测试网 PoC。** 合约、SDK 和玩家页面可在本地验收。尚未登记 Race 合约，主网仅供观察。

## 一期如何进行

![奖池开局、封盘、核验目标区块与结算](docs/images/overview.zh-CN.svg)

1. **自动开局。** 主办方按池固定选项和时间。不同池可并行，同池按期号串行。页面的全局场次号只供检索。
2. **下注。** 每枚 Bet 至少 300 测试 CKB，全部容量都是注额。签名前核对池、期号、脚本、找零和手续费。
3. **归集与封盘。** 只有主办方可归集。按生成高度排序，同高时已入名单的优先。默认第 60 分钟收注截止，后台复查索引和末批归集，第 90 分钟起可封盘。名单在封盘交易确认时固定。
4. **留下承诺。** 任何人可把封盘引用写入 Bitcoin，最晚 H−6 入块。
5. **核验区块。** 等 H 之上至少再出五块。用同一 SPV Client 验证封盘承诺和 H 的 coinbase，共两份证明。后续区块只增加确认深度。
6. **结算。** 有人押中时，主办方按包含历史奖金的总奖池抽成一次，余款按本期押中者的注额比例分配。候选命中但无人押中时，本期有效注额全部加入同池下一期奖金，旧注已输，不再参赛或退款。

H 没有命中候选时，退本期下注，历史奖金保留。证明无效或缺失时仍可补交有效证明，超时退款另走申请和等待流程。

## 运营方不在了怎么办

当期符合条件的结算与退款可由任何人完成。只有原主办方能续期。主办方永久失联时，历史奖金可能永久锁在原池。

- **已有归集名单时**，任何人都能到时封盘、在 Bitcoin 留下承诺并结算。其他人不能追加下注。
- **没有归集时**，玩家各自退回未纳入的 Bet。带奖空期到期后，任何人可将其转回 Ready。原主办方只能取回扣除历史奖金和 Cell 占用后的余额。其他人不能接管，旧注不再退款。
- **未入池的下注**到该 Bet 的退款时间后，任何人都可以代退。全部本金逐份付回原收款 lock，网络费由提交者另付。
- **漏单记录**由第三方只读重放公开交易，按主办方列出已封盘期的遗漏份数和应入围份数。迟到、超额、同高落选和未封盘另列。报告不改变名单或付款。
- **封盘后一直等不到证明的一局**，分两笔交易退款，两笔任何人都能发。过了这一局的结果截止时间，先发一笔申请整局退款。等待期从这笔申请确认时起算，期满以后可以发退款交易，只退本期原注额，历史奖金保留。等待期满只是开放退款。退款交易确认以前，有效证明到了仍然可以照常结算。

## 要知道的限制

- **测试网上结果可以被操纵。** 测试网出块几乎没有成本，谁都能自己出目标区块。这个 PoC 验证的是归集、封盘、取证和结算的流程。
- 每期最多 2,000 份新注。历史只保存经溢出检查的金额，不占名额，累积不限期数。
- 不设「其他」。矿池换址可能使本期作废。重组时重算 H，实际付款看 CKB 交易。
- 主办方可能漏掉合格下注，原因包括同步延迟、交易冲突或主动排除。报告无法证明动机，同高超额时也无法证明应该选中哪一笔。

## 设计稿

详细设计见 [docs/design.zh-CN.md](docs/design.zh-CN.md)：数据结构、逐笔交易的规则、各条规则挡住什么，以及用例表。目前只有中文稿，英文版等规则稳定以后再出。

## 进度

| 里程碑 | 状态 |
| --- | --- |
| 合约 | CKB-VM 覆盖开局、按区块归集、挤出原额返还、封盘、SPV 结算、退款等待期补交证明、整局和独立退款、续期及停池，已测 2,000 份名单。 |
| [TypeScript SDK 和命令行](race-sdk/README.zh-CN.md) | 基于 CCC 构造交易、生成映射、交接封盘 PSBT 并独立结算。六种结算结果逐字节对照 VM 用例，真实一期仍待部署联调。 |
| [网络配置](docs/deployment.zh-CN.md) | Bitcoin Testnet3 和 Testnet4 共用 CKB 测试网，各自使用独立清单、只读服务配置和索引。两张测试网和主网均可离线检查，均未登记 Race 合约。 |
| 主办方与观察者 | [SQLite 只读服务](apps/race-feed/README.zh-CN.md)、按池核对与执行，以及[独立漏单报告](tools/omission-report/README.zh-CN.md)。 |
| [Blockrace](apps/web/README.zh-CN.md) | Testnet3、Testnet4、只读主网及独立练习场。UniSat 交易需要已登记合约的测试网。 |
| 玩法问答 | 在练习场或网络页的页眉打开问答，查询下注是否入池、赛果、分奖、滚存和退款。 |

## 合约检查

使用 `rust-toolchain.toml` 固定的 Rust 1.100.0、rustfmt、Clippy、RISC-V 目标、Python 3.11+、clang、GNU Make 和 Node.js 22.12+。首次执行 `make setup`。如本地已有两份指定提交，可先执行 `bash scripts/dependencies.sh /path/to/spv /path/to/ccc`。`make preflight` 离线检查合约、SDK、网页和配置，将 RISC-V 二进制、CKB 代码哈希及代码 Cell 最低容量写入 Testnet3 的 `build/preflight-testnet3/` 和 Testnet4 的 `build/preflight-testnet/`。如需生成 ckb-cli 部署配置，将部署人的 20 字节公开 secp lock args 传给 `python3 scripts/preflight.py --network testnet3 --lock-args PUBLIC_LOCK_ARGS`（Testnet4 用 `--network testnet`），进入上述目录核对。以上命令均不签名、不部署。部署后再登记已核实的链上 outpoint 和 SPV 实例。

```sh
rustup toolchain install --no-self-update
make setup
make preflight
```

版本 4 的池标识取首笔输入前序 outpoint 与开局输出绝对序号（u64 小端）的 CKB 哈希。期号从 1 递增。开局输出对应位置的 witness 携带 PoolMap。

合约在建局时用 `race-judge` 校验矿池映射。该库通过 `btc-tx` 读取 coinbase，按选项累加各登记脚本实际收到的聪数。离线回放固定了两个选项。前两个区块各付给一个登记选项，第三个区块的收款脚本都在映射之外。另用一份排除首块收款地址的映射，验证 840,000 未命中时，不能用 840,001 替代。样本取自主网区块 [840,000](https://blockstream.info/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5)、[840,001](https://blockstream.info/block/00000000000000000001b48a75d5a3077913f3f441eb7e08c13c43f768db2463) 和 [840,002](https://blockstream.info/block/00000000000000000002c0cc73626b56fb3ee1ce605b0ce125cc4fb58775a0a9)。

PoC 测试构建将合约手续费硬上限设为 1,000,000 shannon（0.01 CKB）。部署时通过 `RACE_FEE_CEILING_SHANNONS` 在构建阶段选定上限，随实际部署的脚本记录。

## 目录

合约、Molecule 数据结构和 VM 集成测试在 `contracts/race/`。

```txt
contracts/race/      合约，数据定义先放在里面
crates/race-judge/   矿池映射、指定高度判定和分奖参考计算
race-sdk/            CCC 交易构造、运营和结算命令行
apps/                只读服务与玩家页面
deployments/         部署信息：网络、合约地址、SPV 实例
```

## 依赖

[准备脚本](scripts/dependencies.sh)固定了贡献 fork 中的 [Rust 验证库和向量](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/fd8ba4257020306c6bae466b0748bd1e42325de0/verification)及 [CCC Bitcoin 包](https://github.com/Chengxing-Alter-Ego/ccc/tree/28fac9297c862645996d7db9d7d90fe388b0c49a/packages/bitcoin)，构建前逐字节比对两份 BTCC 测试向量。

## 许可证

[MIT](LICENSE)
