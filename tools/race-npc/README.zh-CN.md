# 用五个测试账户操作 React 表单

[English](README.md) · [启动主办方](../race-operator/README.zh-CN.md) · [测试配置](testnet3.example.json)

此工具在 jsdom 中渲染正式的 React 赛场组件，选择马匹、填写金额，提交时经 CCC UniSat 适配器和专用测试签名器发出 CKB 测试网交易。浏览器扩展连接、弹窗和人工签名需要[单独验收](https://github.com/EthanYuan/btc-mining-pool-race/issues/45#issuecomment-7767678599)。

## 配置

先按主办方指南运行 make setup，准备 RUN、清单和凭据。在仓库根目录使用 Node.js 22.22。独立运行时可用 `RACE_NPC_CREDENTIALS` 指向凭据目录。系统服务优先使用 `CREDENTIALS_DIRECTORY`。仅使用五个独立的 32 字节测试凭据文件，文件名为 player1.key 至 player5.key，禁止其他用户读取。

```bash
npm ci --ignore-scripts --prefix tools/race-npc
npm run build --prefix tools/race-npc
cp -n tools/race-npc/testnet3.example.json "$RUN/npc.json"
node tools/race-npc/dist/run.mjs --config "$RUN/npc.json" --addresses
```

1. 将输出的公开锁哈希填入 npc.json 的 lockHashes。向对应的 ckt1 地址准备测试 CKB。普通单签地址和 BTC 身份的 OmniLock 分别计余额。
2. 将 feed 设为实际 HTTPS 服务根路径，例如 `https://race.example.org/testnet3`。不要加 /v1。manifest 和 state 相对配置文件解析。将 pools 换成允许参与的完整池 ID 列表。
3. 主办方联动时保留 state 为 npc，manifest 为 testnet3.json，按顺序保留 player1 至 player5。五个账户先随机覆盖不同马匹，再分配剩余选择。每人每期一笔 300 至 310 测试 CKB，单笔费用上限为 1,000,000 shannons。
4. 示例 maxTotalCKB 为 1,550，累计统计该状态目录的已记录及待确认注额，退款也不重置。连续运行需要明确设置累计额或在授权无限期的测试环境中省略该字段。此工具仅支持 Testnet3。

## 预演或运行

独立预演前设置 EVENT 为大厅显示的全局场次号。在仓库根目录运行下行。预演可能写入本地选择计划，不签名，不广播。没有符合条件的场次会跳过。

```bash
node tools/race-npc/dist/run.mjs --config "$RUN/npc.json" --event "$EVENT"
```

独立执行时追加 `--send` 才会广播。若要轮询，可追加 `--watch`。主办方已开启 npc 时由它调度，避免并行启动独立进程。余额、活跃映射、开局确认、剩余名额和截止时间都会影响是否提交。

运行目录或 state 中的 STOP-OPEN、PAUSE、STOP-WORKER 均可阻止后续测试。每个开局输出与账户都有唯一的 .bet.json 回执，广播前先登记交易哈希。结果不明时核对链上交易和归集名单，保留回执，避免重复下注。
