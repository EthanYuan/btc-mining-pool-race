[English](README.md) | 简体中文

# Race 玩家数据接口

本地只读服务按 Race v4 的交易格式索引 CKB 历史，包括已经花掉的 Bet，并查询指定 Bitcoin 高度的 coinbase。玩家不用注册。服务不接触私钥，也不签名或广播交易。SQLite 随程序编译，无需单独部署数据库服务。

## 在本机启动

先安装稳定版 Rust、能编译 SQLite 的 C 编译器和支持 HTTPS 的 curl。在仓库根目录执行以下命令。

```sh
cargo fetch --locked
mkdir -p build
cargo build --release --locked --offline -p race-feed
target/release/race-feed check-config config/feed.example.json
target/release/race-feed serve config/feed.example.json build/chain-only.sqlite 8787
```

打开[当前快照](http://127.0.0.1:8787/v1/snapshot)。[服务配置](../../config/feed.example.json)选用 [CKB 测试网与 Bitcoin Testnet4 清单](../../deployments/testnet.json)。未配置部署时，读取成功后可见 `status: "unconfigured"`、`lobby: null` 和 `rounds: null`。Bitcoin 数据可能稍后返回。读取 [Testnet3](../../config/feed.testnet3.example.json) 时，参数改用 `config/feed.testnet3.example.json`、`build/testnet3.sqlite` 和端口 `8789`。执行 `make e2e` 会分别读取两张测试网一次。Cargo 的 offline 参数只管依赖下载，运行中的服务会访问配置的节点。

同时运行主网与测试网、登记合约和索引范围、更换 SPV 实例的方法见[网络配置](../../docs/deployment.zh-CN.md)。[原单文件配置](testnet.json)仍可使用。服务核对所选网络和完整脚本，无法发现配置中缺少的奖池，也不能独立证明节点返回了所有交易。

服务只监听 IPv4 回环地址，允许 localhost 和 127.0.0.1 来源的普通 GET 请求。前端可轮询快照。CKB 和 Bitcoin 分别在每次刷新结束 20 秒和 60 秒后再次查询。

Testnet3 默认先查 Blockstream，失败后改查 mempool.space。可在 `bitcoinFallbacks` 中按顺序列出备用 Esplora 地址，省略该字段时只使用主源。切换时会重新核对创世区块并从头查询本次观测所需的数据。所有来源都失败时，缓存的最新区块仍标为过期。

Testnet3 只读服务按哈希请求原始区块，核对区块头哈希和交易 Merkle 根后读取 coinbase。取不到原始块时可按交易 ID 核对首笔交易。Esplora 返回 404 时最多短暂重试两次。首次预览仍只读 12 块，更新时沿父块哈希回查到已有记录或 144 块上限。

## 接入「我的下注」

前端从钱包取完整收款 lock，计算标准 CKB script hash 后查询。任何人都能查询公开记录，服务端能看到请求的哈希。钱包有多个收款 lock 时，逐个查询，再按 outpoint 合并。刚广播的交易由钱包或浏览器暂存。上链后，按交易哈希和十进制输出序号逐笔对上 Bet，改用接口返回的状态。练习场记录单独存放。

| GET | 返回内容 |
| --- | --- |
| `/v1/snapshot` | 网络、CKB 同步位置、最新 Bitcoin 区块、全部活跃奖池 `lobby` 和已索引期次的首页 `rounds`。公共快照的 `account` 始终为空。 |
| `/v1/trends` | 按高度降序返回最多 144 个连续的 BTC 区块。后台分批补齐，只发布与当前链尖相连的记录。大厅快照仍最多返回 12 块。 |
| `/v1/rankings?days=7` | 按开局时间筛选同一 CKB 检查点下最近 1、7 或 30 天的已确认赛果。省略 days 查全部。地址组胜率包含滚存，玩家按收款 lock 分别统计入围注数和去重期数。实收奖金仅加总中奖输出，以十进制字符串表示 shannons。 |
| `/v1/rounds?limit=20` | 按开局高度倒序列出各期，含进行中的期次。按 `phase` 区分历史。 |
| `/v1/round?pool=0x…&period=1` | 指定期次和按名单顺序排列的 Bet outpoint。每期保存自己的映射、参数和开局引用。 |
| `/v1/bets?lockHash=0x…&limit=20` | 该收款 lock 在配置范围内的所有下注，包括独立退款。按生成高度和内部行号倒序。 |
| `/v1/bets?pool=0x…&period=1` | 该期全部已索引 Bet，按 outpoint 与名单关联。可以在开局前观察到独立 Bet。 |
| `/v1/target?pool=0x…&period=1` | H 的 coinbase、收款脚本、各组实收聪数和 H 上方的区块数。尚未到 H 时 `target` 为空。暂定命中、CKB 实际付款和取证失败分开表示。 |

需要非空数据时，用[离线接口样例](example.json)里的请求路径和响应。CKB 事件为合成数据，Bitcoin 交易来自主网第 840,000 块。在线服务不会加载该文件。

- 逐页读取 `items`，在原查询后加 `&cursor=<nextCursor>`，直到下一页游标为空。默认每页 20 条，上限 100 条。游标绑定查询范围和 CKB 快照。收到 HTTP 409 后重新读第一页。出错时保留上次核实的高度。
- 已配置但查不到任何赛事时，返回 `ready` 和空数组。刷新失败时可返回 `stale` 和上一次核实的记录。HTTP 503 表示部署缺失、正在同步或取证不可用。Bitcoin 有独立状态。所有数据只供展示。请求失败时保持原来的模式。
- shannon、聪和期号都用十进制字符串传输，按整数处理。以 `Ms` 结尾的 CKB 时间戳用毫秒，其余时间用 UNIX 秒。快照时钟来自本机。未花费 Bet 的退款时间与 CKB 区块时间中位数比较。`openingConfirmations` 含开局块，归集不会重置它。
- 未找到开局时注单为 `locked`，合格的注单为 `queued`，已知不能入池的为 `excluded`。未消费的 Bet 到期变为 `returnable`。链上交易可以产生 `included`、`displaced`、`returned`、`won`、`lost` 和 `rolled`。最新状态附交易、实际付款序号与金额。金额为空时尚未观察到付款。可退款和已到账分开展示。
- Bitcoin 数据源提供第零笔交易和区块哈希。服务核对创世块、高度、交易 ID、coinbase 结构和登记映射，只给出暂定结果。这里尚未验证 SPV、按计划分配场次号、估算钱包费用或开放签名。实际付款按 CKB 输出记录。结算读取逻辑已用夹具验证，完整赛局仍待部署。

## SQLite 和恢复

首次打开时执行[建表 SQL](schema.sql)。每个文件使用一个写进程，读取请求使用只读连接。SQLite 运行时可能在主文件旁生成 WAL 和共享内存文件，所在目录需可写。需要重建时停服，用同一份可信配置和新的文件名启动。

| 表 | 用途和查询方式 |
| --- | --- |
| `identity` | 两条链、合约、SPV 实例、起始高度和排序后奖池列表的指纹。不保存 RPC 凭据，不建个人账号表。 |
| `checkpoints` | CKB 高度、哈希、区块时间和中位时间。每批数据与同步进度在同一事务中提交。 |
| `periods` | 按池和期号唯一记录开局。内部行号只用于分页时区分同高记录。 |
| `versions` | 各同步点发生变化的赛局状态，含开局映射、名单顺序、金额和结算交易引用。 |
| `bets` | 唯一 outpoint、奖池、期号、生成块、收款 lock、选项、注额与退款时间。可按收款 lock 或池和期号直接翻页。 |
| `changes` | 当前链上各注的状态变化。按 Bet 和高度索引，查出分页快照当时的最新状态。 |

每次刷新核对创世块、索引进度和已保存区块的主链哈希。没有新块时不查交易历史。有新块时从上次高度加一开始，每批最多 2,048 块，按完整 type 分页读取。发生重组时，找到仍在主链的最近同步点，只重放其后记录。没有匹配的同步点时从配置的首块开始。发现数据冲突会中止该批。Bitcoin 的新观测不会撤销 CKB 付款记录。

## 验证与测量

```sh
make check
RACE_BENCH_DB="$PWD/build/size-run.sqlite" cargo test --release --locked --offline -p race-feed profile_player_history -- --ignored --nocapture
```

选择未占用的文件名。可选的磁盘测试生成最多 100 万笔合成下注，每笔有一条入池记录，每 2,000 笔记录一次同步进度。一个 lock 占全部下注的 10%。测量写入时间，分别对首页和接近最早一批记录的页面做 201 次热缓存查询，每页 20 笔，包含 JSON 序列化。结果不包含节点下载、完整期次和名单历史、HTTP 延迟、并发请求及浏览器渲染。可据此估算本机索引开销。实际部署的容量上限仍需单独验证。

## 场次登记

在同一部署的索引数据库登记预告。下例使用主办方本地变量。HTTP 接口保持只读。取消命令只撤回尚未开局的预告。

```sh
race-feed plan "$PROFILE" "$CACHE" "$POOL_ID" "$PERIOD" "$OPENS_UNIX" "$TARGET_HEIGHT"
race-feed cancel-plan "$PROFILE" "$CACHE" "$POOL_ID" "$PERIOD"
```

`/v1/snapshot` 的 `plans` 给出计划开局的 UNIX 秒数 `opens`、目标高度 `height`、池 ID、期号和场次号 `event`。同一池和期号按相同参数重试时返回原号，取消后保留该号。出现链上开局后，以链上条款为准。场次号同时出现在 `lobby`、`rounds` 和 `/v1/round`。按池 ID、期号和开局输出核对实际资金。

首次升级按开局区块高度和原记录顺序给已有期次补号。重组保留编号并在 `opening_log` 标记失效输出，替代开局沿用原号。使用 SQLite 在线备份保存数据库和场次登记。仅靠链上重扫无法恢复撤回的计划或原始登记顺序。保持监听池顺序不变才能沿用前端字母。

### 重建场次编号

每次提交索引前，服务汇总本批次所有池的开局交易，再按 CKB 开局高度分配未预留的场次号。同一高度按池 ID、期号升序排列。已有编号和预告保持不变。重扫只能重建上链事实。要保留人工预告、撤销和重组历史，换库前先备份原索引并核对每场的池 ID、期号与开局引用。
