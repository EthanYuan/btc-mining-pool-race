[English](README.md) | 简体中文

# 独立漏单率报告

合格且本应入围的下注，有多少没进封盘名单？第三方可以用自己的 CKB 节点和索引器核对。运行工具无需主办方接口、钱包、签名或 Bitcoin 交易。工具只读，不能改名单、转账或触发退款。

工具按 [Race v4 设计](https://github.com/EthanYuan/btc-mining-pool-race/pull/1)和[独立 Bet 格式](https://github.com/EthanYuan/btc-mining-pool-race/pull/3)解析。仓库里的[页面](example/index.html)、[统计](example/report.json)和[证据](example/evidence.json)均为模拟数据。下载整个示例目录，打开 `index.html` 即可离线查看中英双语报告。

页面默认显示中文，点右上角 **EN** 切换英文。点**查看漏单**可以跨期核对。选择某一期，展开下注明细就能看到 CKB 区块、完整交易哈希和输出序号。点**链上凭据**查看奖池、开局和首次封盘交易。点主办方或快照可核对统计范围，点**下载数据**可保存两份 JSON。

每个方块代表一个应入池名额，图中只表示数量，不代表下注顺序。超过十个名额时按比例画条形图。页面无需 JavaScript 或外部资源，使用支持原生弹出层的现代浏览器即可。

## 复算示例

准备稳定版 Rust、rustfmt、Clippy 和 Make。每次输出都使用新目录。缓存好依赖后，检查、生成示例和复算均可离线进行。

```sh
cd tools/omission-report
cargo +stable fetch --locked
make check
make example OUT=local-sample
cargo run --locked --offline -- replay example/evidence.json local-replay
diff -r example local-replay
```

第一期应收五份，漏了一份。第二期五份同高下注争三个名额，实际收了三份。合计漏单率为 **1 / 8 = 12.5%**。第一期漏掉的那份即使后来退款，记录仍保留。一份迟到、两份同高落选和第三期到期未封盘分别列出。

## 观察已部署的奖池

选择支持 CKB JSON-RPC、历史交易、批量请求和索引器的节点。在线读取还需支持 `--retry-all-errors` 的 `curl`。按可信部署记录在本机填写 `deployment.json`，替换占位符、节点地址和示例哈希类型。每项填写一个完整奖池 type 脚本。每份报告只汇总同一网络、同一主办方 lock 哈希的奖池。确认数默认 24，包含快照所在区块。

```json
{
  "rpc": "http://127.0.0.1:8114",
  "genesis": "0x<32-byte network genesis hash>",
  "confirmations": 24,
  "pools": [
    {
      "code_hash": "0x<32-byte deployed Race code hash>",
      "hash_type": "data2",
      "args": "0x<32-byte pool ID>"
    }
  ]
}
```

```sh
cargo run --locked --offline -- live deployment.json report-001
```

Cargo 的离线参数只关闭依赖下载。在线读取仍会访问指定的 CKB 节点。工具按完整 type 脚本分页查到固定高度，包含已经花掉的 Bet。它只取匹配的历史交易和相关区块头，读取前后核对索引进度和快照区块。发现历史断档、网络不符、格式不支持或名单对不上时停止发布。等待索引追平后重试，发生重组时从当前主链重建。

## 解读和验证

1. 从各池首期开局开始，按 outpoint 识别每份 Bet。核对期号、生成高度、时间戳、选项、注额和退款条件，重放归集和挤出，逐次核对名单，取首次封盘结果。
2. 按生成高度从早到晚分配名额，逐高度累加应收数减实际入围数的正差。晚注不能抵消遗漏的早注。同高竞争有时只能确定缺几份，无法具体到人。金额区间只表示涉及的注额，不代表损失。
3. 用已确认封盘各期的漏单总数除以各期 `min(合格份数, 名额上限)` 之和。分母为零时报告显示“暂无数据”，JSON 记录 `null`。同时查看进行中和到期未封盘的期数。后续分奖、累积或退款不改变这项记录。

发布时将三个输出文件放在一起。节点凭据和本地部署文件留在本机。证据含公开交易字段，可能包含收款脚本。核对奖池范围、创世块、快照区块、样本量和主办方哈希。复算只能核对所给证据的计算和历史一致性，无法证明索引器返回了全部下注、报告涵盖全部奖池或主办方有意漏单。可用独立节点重建核对。主办方换用另一个 lock 后单独统计。
