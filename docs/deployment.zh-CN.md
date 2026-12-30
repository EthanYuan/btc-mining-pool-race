[English](deployment.md) | 简体中文

# Race 网络配置

按需为每张网启动一个只读服务。[Testnet3](../deployments/testnet3.json) 和 [Testnet4](../deployments/testnet.json) 共用 CKB 测试网，Bitcoin 创世块不同，须分别使用独立的 SQLite 文件。[主网](../deployments/mainnet.json)只读。三份默认清单的 `deployment` 均为 `null`，服务接通后可查看高度，交易功能保持关闭。 使用[已登记的 Testnet3 v4 部署](testnet3-runbook.zh-CN.md)可运行已配置的只读服务并构建配套网页。

## 启动独立服务

按[只读服务说明](../apps/race-feed/README.zh-CN.md)准备环境。在仓库根目录执行以下命令。离线检查会读取本地配置和清单，校验部署字段并输出索引指纹。检查不打开数据库、不联网，输出中不含节点地址。

```sh
cargo build --locked --offline -p race-feed
target/debug/race-feed check-config config/feed.testnet3.example.json
target/debug/race-feed check-config config/feed.example.json
target/debug/race-feed check-config config/feed.mainnet.example.json
mkdir -p build
```

每个服务用一个终端。只需联网核对一次时，将 `serve` 换成 `once` 并去掉端口号。

```sh
target/debug/race-feed serve config/feed.testnet3.example.json build/testnet3.sqlite 8789
target/debug/race-feed serve config/feed.example.json build/testnet.sqlite 8787
target/debug/race-feed serve config/feed.mainnet.example.json build/mainnet.sqlite 8788
```

| 来源 | 本机配置 | 核对入口 |
| --- | --- | --- |
| CKB 测试网与 Bitcoin Testnet3 | [Testnet3 配置](../config/feed.testnet3.example.json) | [Testnet3 快照](http://127.0.0.1:8789/v1/snapshot) |
| CKB 测试网与 Bitcoin Testnet4 | [Testnet4 配置](../config/feed.example.json) | [Testnet4 快照](http://127.0.0.1:8787/v1/snapshot) |
| CKB 主网与 Bitcoin 主网 | [主网配置](../config/feed.mainnet.example.json) | [主网快照](http://127.0.0.1:8788/v1/snapshot) |
| [本地练习场](../apps/web/README.zh-CN.md#本地运行) | 开发服务中的内存样例 | 生产构建不包含练习场 |

核对所选清单与快照中的 `network`、`genesis`（CKB）和 `bitcoinGenesis`。两个读取程序分别验证各自的创世块，Bitcoin 独立刷新。未配置部署时，CKB 首次同步成功后返回 `unconfigured`，赛事列表为 null。已经配置部署且尚未索引到赛事时，返回 `ready` 和空列表。数据过期或不可用时明确显示状态，不自动切换到另一张网或练习场。

## 公开部署清单

每次部署发布一份核对过的记录。两条链的标识见 [Nervos 网络参数](https://github.com/nervosnetwork/ckb/wiki/Chains)与 [Bitcoin Core 网络参数](https://github.com/bitcoin/bitcoin/blob/v29.0/src/kernel/chainparams.cpp)。清单中不放 RPC 地址或凭据。

| 字段 | 含义 |
| --- | --- |
| `schemaVersion`、`protocolVersion` | 清单格式为 1，Race 协议版本为 4。 |
| `compatibleFeedVersions` | 兼容的 race-feed 软件包版本列表，须包含当前运行的完整版本号。 |
| `network`、`ckbGenesis`、`bitcoinGenesis` | 网络名和两个 32 字节小写十六进制哈希。只有 CKB 哈希带 0x 前缀。 |
| `deployment` | 只观测链上数据时显式填 null。已有部署时，按核实的部署记录填写下列全部字段。 |
| `deployment.codeHash`、`deployment.hashType` | CKB type 脚本的代码哈希与哈希类型。各奖池的标识分别作为 args。 |
| `deployment.cellDep` | 包含 `outPoint` 和 `depType`。前者包含 `txHash` 和 u32 数字 `index`，后者取 `code` 或 `depGroup`。 |
| `deployment.spvTypeHash` | 所选 CKB 网络上的现行 SPV 实例。 |
| `deployment.feeCeilingShannons` | u64 十进制字符串，与合约构建时选定的 `RACE_FEE_CEILING_SHANNONS` 一致。 |

只读服务检查 CellDep 和手续费上限的格式。构造交易前还需独立核实已部署的二进制和取证服务。轮换 SPV 实例时保留旧清单，已开赛局继续绑定开局时的实例。

## 本机配置

将选用的配置复制到 `config/feed.local.json` 后修改。`manifest` 路径相对该文件解析，`network` 须与清单一致。`ckbRpc` 指向支持历史查询和索引的 CKB 节点，`bitcoinApi` 指向 Esplora 服务，`confirmations` 是正整数，表示开局所需的确认数，示例取 24。私有地址只留在本机，签名密钥不进入只读服务。

登记部署后，将 `watch` 从 null 改成包含 `pools` 和 `fromBlock` 的对象。奖池列表须非空且无重复，起始块高用数字填写，不能晚于第一笔相关 CKB 交易。CKB 哈希和奖池标识均为带 0x 前缀的 32 字节小写十六进制值。部署记录和索引范围缺少任一项时，检查会拒绝启动。

更换网络、创世块、合约脚本标识、SPV 哈希、奖池集合或起始块高后，使用另一个数据库。只更换节点地址或调整奖池顺序可以沿用索引。[原单文件测试网配置](../apps/race-feed/testnet.json)仍能使用原来的链上观测数据库。该格式自带网络信息，不检查清单版本。

[Testnet3](../config/operator.testnet3.example.json) 和 [Testnet4](../config/operator.example.json) 的主办方示例按[赛局参数](design.zh-CN.md)记录排期默认值。收注结束后进入核对期，开奖宽限期从预计目标区块时间算起，退款等待期从申请确认算起。命令行读取对应测试网的运营参数，只读服务不执行自动运营。

## 玩家页面的边界

为每张已启用的网络指定可信的接口地址。页面持续标明当前网络，按链和部署隔离账户查询、待确认的 outpoint 和历史记录。切换时取消旧请求并丢弃旧交易草稿。签名前，钱包、快照、存活的 Round 和登记的 SPV 实例都须与所选部署一致。本地回放在 `make setup-js` 后通过 `npm --prefix apps/web run playground` 启动。练习只用模拟资金，不初始化真实数据源。默认的 `apps/web/dist/` 使用未配置合约的模板。[Testnet3 v4](testnet3-runbook.zh-CN.md) 使用专用构建 `build/player-testnet3-v4/`。
