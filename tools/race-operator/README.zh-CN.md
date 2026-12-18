# 在 Testnet3 启动主办方

[English](README.md) · [部署和首期示例](../../docs/testnet3-runbook.zh-CN.md) · [手动交易](../../race-sdk/README.zh-CN.md) · [测试玩家](../race-npc/README.zh-CN.md)

主办方负责续开自己控制的 Ready 池、归集、封盘、提交 Bitcoin 承诺、核验证明和结算。进程不监听端口。网页和只读服务单独运行。首次开池请使用 SDK，并保留实际使用的脚本映射和每一期的交易回执。

每次无滚存续期都按[脚本筛选规则](../../race-sdk/README.zh-CN.md)重选，最多 32 匹。样本不完整、采样中发生重组、候选不足两匹或映射编码超过 4,096 字节时暂缓开局，不回退到旧名单。每期单独保存采样范围、末块哈希、映射和映射哈希。

## 1. 在仓库根目录构建

在 Linux 或 WSL 的 Bash 中使用 Node.js 22.22、Rust 和仓库要求的 RISC-V 工具链。保留同一终端的 ROOT 和 RUN。以下示例用已发布的 v4 网络清单，只有原主办方能续开其奖池。使用其他部署时换成自己已核实的两份清单。

```bash
set -eu
ROOT="$PWD"
make setup
make preflight
node tools/race-operator/setup.mjs
RUN="$HOME/.local/state/race-testnet3"
install -d -m 700 "$RUN"
cp -n tools/race-operator/testnet3.example.json "$RUN/policy.json"
cp -n deployments/testnet3-v4/{testnet3,feed.testnet3}.json "$RUN/"
```

## 2. 准备运行目录

| 文件 | 设置 |
| --- | --- |
| [policy.json](testnet3.example.json) | targets 的 A、B 对应 feed.watch.pools 的第 1、2 项，值是各自上一期的全局场次号。firstJob 是下一场的全局编号，须与大厅一致。示例中的 1、2、3 仅演示编号。 |
| testnet3.json、feed.testnet3.json | 部署清单和只读服务的同一份池顺序。启动会核对网络、创世块与固定的测试网端点。导入还会核对代码输出和锁。 |
| map-A.json、map-B.json | 为每个目标池提供上一期实际登记的 map 和 poolMapHash。保留生成结果，不能凭收款地址名称还原。 |
| coinbase-window.json | 自动生成的区块缓存，无需预先准备。每次无滚存续期都从当前高度 T 重新计算 T−97 至 T−2 的候选。重用前核对缓存末块哈希，有滚存时保持原表和原名额。 |
| npc.json | 可选。先按[测试玩家指南](../race-npc/README.zh-CN.md)构建并填入五个独立账户的锁哈希，再把 policy.json 的 npc 设为 true。默认不启动玩家。 |

将环境变量 `CREDENTIALS_DIRECTORY` 指向仓库外的凭据目录，服务管理器也可以在启动时挂载。主办方使用 `operator.key`，开启测试玩家时另需 `player1.key` 至 `player5.key`。每个文件为 32 字节二进制，仅所有者可读，限专用测试账户。切勿把凭据写进 JSON、命令行、镜像或日志。

## 3. 先检查再启动

只在未导入过的目录运行一次下列命令。导入要求每个目标都是本主办方的 Ready 输出。保留原有服务状态时跳过 init，直接使用 check。两步均不会广播交易。

```bash
cd "$RUN"
node "$ROOT/tools/race-operator/start.mjs" --init
node "$ROOT/tools/race-operator/start.mjs" --check
```

确认活动场次、下一场编号、BTC 高度和可用承诺次数。主办方需有单个超过 1,500 测试 CKB 的普通 Cell，续开保留 1,200 CKB 和滚存。每笔 BTC 承诺至少保留 295 测试聪找零。优先用一个已确认输入，手续费 160 聪。单笔不够时按金额从大到小选用主办方的 P2WPKH 输入，最多 4 个。每增加一个输入加 69 聪，2 至 4 个输入的手续费分别为 229、298、367 聪。签名后核对实际虚拟大小，确保费率至少为 1 聪/vB。直接用零钱发送承诺，无需另发合并交易。可用次数按找零逐次确认后再使用估算，并扣除已开场次的预留，不能据此同时发送全部交易。新回执在 `inputs` 中记录每个输入，旧回执的 `input` 仍会核对。每笔 CKB 网络费上限为 0.01 测试 CKB。启用玩家后每人至少准备 425 测试 CKB。

以下命令会持续签发测试网交易。每套状态只运行一个实例，禁止并行使用旧脚本或另一个状态副本。

```bash
cd "$RUN"
node "$ROOT/tools/race-operator/start.mjs" --run-testnet3
```

默认按至少 80 分钟的间隔挑选已就绪的池，下注窗口 110 分钟，留 20 分钟核对，最多同时跟进 12 场。开局需 24 个 CKB 确认。目标高度至少领先 38 个 BTC 区块，承诺须在 H−6 或更早入块，结果等到 H+5 再核验。出块过快、余额不足、没有可复用输出或证明服务异常都会影响排期。

## 4. 运行与恢复

- 查看 `status.json`、`balance.json`、各场 `rN-*.json` 和对应日志。检查开局、名单、承诺高度、支付与退款输出。申请退款后等待期内仍可用有效证明结算。空场、缺少映射或广播结果不明时先核链，再按 SDK 手册处理。
- 在运行目录执行 `touch STOP-OPEN` 停止新开局、测试下注和领水，继续处理旧场。用 `touch PAUSE` 暂停后续动作，或 `touch STOP-WORKER` 让循环退出。正在执行的交易可能完成。保留所有回执，停稳后备份整个状态目录。恢复前核对链上状态，移走对应标记并在同一目录继续。
- `freeFaucet` 默认关闭。启用后，玩家余额低于 735 测试 CKB 或主办方可用 BTC 承诺少于 3 次时，按地址间隔至少 24 小时尝试免费申请。余额以链上到账为准，遇验证码需人工处理。
- 主网只允许在独立空目录将 [mainnet.example.json](mainnet.example.json) 复制为 policy.json 并运行 `node "$ROOT/tools/race-operator/start.mjs" --check`。仅校验配置，禁用签名、玩家和领水。
