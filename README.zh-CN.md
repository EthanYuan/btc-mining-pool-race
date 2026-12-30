# btc-mining-pool-race

[English](README.md) | 简体中文

![几个矿池沿着跑道冲向终点的 Bitcoin 区块](docs/images/banner.svg)

猜哪个登记收款组会在 Bitcoin 指定高度 H 收到正数 coinbase 输出总额的至少九成。只看这一块。名字和标签只作参考，实际收款脚本决定结果。

> **测试网 PoC。** [CKB 测试网与 BTC Testnet3 的 v4 部署](docs/testnet3-runbook.zh-CN.md)已有链上记录。默认构建使用空白清单。主网只读。

## 在本地运行练习场

准备 Node.js 22.12 或更高的 22.x 版本、npm 和 GNU Make。Windows 上可用 WSL。在仓库根目录运行以下命令，首次使用或锁文件变更时才需要第一行。

```sh
make setup-js
npm --prefix apps/web run playground
```

打开[本地练习场](http://127.0.0.1:5173/?mode=playground&lang=zh-CN)，端口以 Vite 输出为准。练习只用模拟 CKB，无需连接钱包、节点或主办方服务。可直接[回放分奖、退款和漏收等场景](apps/web/README.zh-CN.md#场景回放)。按 Ctrl+C 停止。

生产构建不包含练习场。旧练习链接会打开指定网络的实网大厅，未指定网络时进入 Testnet3。模拟选择不会带入大厅，也不会提交下注。

## 在本地预览多匹赛马

在仓库根目录完成 `make setup-js` 后运行以下命令。

```sh
npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5186 --strictPort
```

打开 [16 匹赛马](http://127.0.0.1:5186/track.html?size=16)。可以切换到 2、4、5、6、8、12、16、24 或 32 匹。预览复用大厅的赛道与矿池判定展示逻辑，使用模拟区块，不连接钱包或节点。生产构建不包含预览页。可查看[镜头与结果演示](apps/web/README.zh-CN.md#在本地预览多匹赛马)。

## 启动主办方

首次开池按 [SDK 手册](race-sdk/README.zh-CN.md)准备映射、开局并保存回执。续开自己控制的 Ready 池时，先在仓库根目录运行 `make setup`、`make preflight` 和 `node tools/race-operator/setup.mjs`。按[主办方启动指南](tools/race-operator/README.zh-CN.md)准备独立状态目录和凭据。仅在首次导入时运行 `--init`。

```bash
ROOT="$PWD"
cd "$HOME/.local/state/race-testnet3" || exit 1
node "$ROOT/tools/race-operator/start.mjs" --check
```

检查通过后，用同一路径的 `--run-testnet3` 启动签名和广播。可选的[五个测试玩家](tools/race-npc/README.zh-CN.md)默认关闭。查阅[阶段报告](https://github.com/EthanYuan/btc-mining-pool-race/issues/45)和[真实钱包记录](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)。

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
- 每期登记 2 至 32 组矿池收款脚本。整张表编码后最多 4,096 字节。开局前可[离线检查表大小](race-sdk/README.zh-CN.md#开局前检查矿池映射)。
- 每期最多 2,000 份新注。历史只保存经溢出检查的金额，不占名额，累积不限期数。
- 不设「其他」。矿池换址可能使本期作废。重组时重算 H，实际付款看 CKB 交易。
- 主办方可能漏掉合格下注，原因包括同步延迟、交易冲突或主动排除。报告无法证明动机，同高超额时也无法证明应该选中哪一笔。

## 设计稿

详细设计见 [docs/design.zh-CN.md](docs/design.zh-CN.md)：数据结构、逐笔交易的规则、各条规则挡住什么，以及用例表。目前只有中文稿，英文版等规则稳定以后再出。

## 如何使用 BTCC

Race 在封盘时使用 BTCC 的 `0x01` 格式。`cellCommitment({ outPoint, blockHash })` 绑定原封盘 Cell 和生成区块。结算只要求存在一个匹配输出，同一笔交易可以包含其他局的承诺。合约另验封盘截止高度和目标块。

## 进度

| 里程碑 | 状态 |
| --- | --- |
| 合约 | CKB-VM 覆盖开局、按区块归集、挤出原额返还、封盘、SPV 结算、退款等待期补交证明、整局和独立退款、续期及停池，已测 2,000 份名单。 |
| [TypeScript SDK 和命令行](race-sdk/README.zh-CN.md) | 基于 CCC 构造交易、生成映射、离线检查映射大小和哈希、交接封盘 PSBT 并独立结算。六种结算结果逐字节对照 VM 用例，Testnet3 已验证实际期次和双证明结算。 |
| BTCC | SDK 和合约使用短格式的 Cell 引用。Race 查找匹配的承诺，并单独验证封盘条件。 |
| [网络配置](docs/deployment.zh-CN.md) | Bitcoin Testnet3 和 Testnet4 共用 CKB 测试网，各自使用独立清单、只读服务配置和索引。两张测试网和主网均可离线检查。[Testnet3 v4 手册](docs/testnet3-runbook.zh-CN.md)提供已核实的代码输出与13 个池的配置。[15 场测试报告](https://github.com/EthanYuan/btc-mining-pool-race/issues/45)列出逐笔交易。 |
| 主办方与观察者 | [SQLite 只读服务](apps/race-feed/README.zh-CN.md)、按池核对与执行、以最多四个已确认输入支付 Testnet3 承诺交易费，以及[独立漏单报告](tools/omission-report/README.zh-CN.md)。退款申请消耗封盘记录后，主办方可从申请回执继续执行超时退款。主办方复核封盘所在的主链区块，分批查找承诺，核实超时预留后继续申请和执行退款。Testnet3 只读服务与主办方都支持 Esplora 多源切换。主办方释放预留和核实缺失承诺的截止区块时要求双源确认。 |
| 公开监督 | [自行复核](tools/omission-report/README.zh-CN.md#运行-testnet3-监督与费用报告)。Testnet3 顶部导航直达独立监督报告。展开历史漏单率可查看统计笔数与时间口径。单场展示本场网络费用，目标区块未命中时在首屏说明退款原因。 |
| 协助推进比赛 | Testnet3 可预览封盘、BTC 承诺、凭证结算、申请或执行整局退款。协助者通过钱包支付网络费。开局和归集由主办方负责。进入退款流程后，赛马停止竞跑，页面区分等待期和待执行退款。等待期间显示最早可退款时间，核实有效证明后才显示结算入口。 |
| 页面时间 | 开局、截止与退款时间跟随浏览器时区，并标明当地偏移量。 |
| 动态选马 | 无滚存时，主办方每局跳过最新两块，用此前连续 96 块重选。按九成命中次数排序，跳过与已入选脚本共同收款的候选。每局 2 至 32 匹，有滚存时保留原表。 |
| 选择赛马 | 超过 4 匹时，桌面和手机均可在同一份名单中按下注占比或马号排序。5 至 6 匹默认按马号，更多时默认按入围金额降序，同额按马号。桌面用箭头翻页，手机上下滑动。排序保留选马、跟拍和输入金额。 |
| 本场战况 | 共用表头区分近 12 个 BTC 区块的命中率和本场入围金额占比。点选赛马即跟拍并展开金额输入。连接钱包并填写有效金额后，按钮分两行显示赛马和注额。单独切换镜头不改所选赛马。逐笔注单默认展开，每页 20 笔。Testnet3 无结转的新场次默认最多入围 2,000 注，每次最多归集 64 笔。 |
| 区块回放 | 每匹马对应本场登记的一组脚本，最多回看 12 个连续 BTC 区块。历史命中率影响动画配速，本场分奖按目标块与合约执行。 |
| 赛果 | 根据分奖交易的到账输出展示冠军马、中奖注数与金额。退款后赛马回到草场。网页显示当前地址可用的测试 CKB，签名返回后再次检查下注窗口。 |
| 目标块 | 按聪显示 90% 的命中门槛。若收款最多的马只有一匹且未命中，显示它还差多少聪。 |
| 实网统计 | 按本场收款脚本比较最近 24、72 或 144 个连续 BTC 区块的出块走势。两次刷新间超过 12 块时也能沿父块哈希接回历史记录。排行榜根据已确认赛果统计地址组胜率、玩家命中率和实收奖金。「我的下注」单独查询收款记录。 |
| [Blockrace](apps/web/README.zh-CN.md) | Testnet3、Testnet4 和只读主网共用实网大厅。练习场仅在本地开发服务中提供。通过 CCC 选择钱包，识别指定测试网客户端的手续费包装器并核对所选账户。 |
| [主办方](tools/race-operator/README.zh-CN.md)与[测试玩家](tools/race-npc/README.zh-CN.md) | 在 Testnet3 轮流续开、归集、封盘、提交承诺和结算。按需启用测试玩家及免费测试币申请。 |
| 赛程 | 每张卡片标明当期的 BTC 目标高度。本地练习场和实网大厅都能按高度（如 `#5,416,576`）、场次或奖池搜索。服务保存场次号，池号按监听清单顺序显示。交易与回执仍按链上奖池 ID 和期号核对。未预告的场次按开局高度编号。进行中的场次集中展示，桌面每排六场，窄屏自动换行。其余场次可翻页查看。 |
| 下注回执 | 用奖池、期号和下注输出来核对是否入围。页面在调用钱包前检查 Bitcoin 承诺时间是否充足。 |
| 赛道 | 每期 2 至 32 匹赛马共用连续赛道，按号码分配独立中英文名与颜色。可全景观看、自动跟拍自己的马或指定号码。跟拍时，目标马会在前景放大，马名与鞍号用引导线相连。所有跑道都位于远端护栏内侧。BTC 区块和 coinbase 收款影响画面，CKB 新块触发光带。全屏、暂停和减少动态效果均可用。分奖以链上结果为准。 |
| 合约构建 | 在 Ubuntu 24.04 上用 Clang 18 核对已部署的 Testnet3 v4 合约哈希。 |
| Testnet3 续局 | 每个池就绪后可自动续开。各场使用不同的 BTC 目标高度。专用网页构建核对 v4 部署并测试钱包入口，链状态栏列出刷新失败原因和上次核实时间。时区测试覆盖 GMT 与 GMT+0 两种零时差写法。 |
| 真实测试网下注 | 优先显示可下注的局，区分已满和截止，链接定位到奖池与期号，交给已连接的钱包签名前核对最低注额。 |
| 玩法问答 | 在本地练习场或实网大厅的页眉打开问答，查询下注是否入池、赛果、分奖、滚存和退款。 |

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
tools/race-operator/ Testnet3 常驻主办方与独立主网配置检查
tools/race-npc/      React 表单和 CCC 测试签名器
apps/                只读服务与玩家页面
deployments/         部署信息：网络、合约地址、SPV 实例
```

## 依赖

[准备脚本](scripts/dependencies.sh)固定了[Rust 验证库和向量](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/c1f8f3185f5842dc5566f1bb5cb054ff74c17ad0/verification)及 [CCC Bitcoin 包](https://github.com/Chengxing-Alter-Ego/ccc/tree/8e1cf6204a2ceac4396adadbf97dad34a8e6eff1/packages/bitcoin)，构建前逐字节比对两份 BTCC 测试向量。

## 许可证

[MIT](LICENSE)
