# 矿池赛马玩家页面

[English](README.md) | 简体中文

默认打开 Testnet4，可切换到 [Testnet3](http://127.0.0.1:5173/?network=testnet3&lang=zh-CN)、只读主网和练习场。服务接通后，即使还没有配置 Race 部署，也可以查看 CKB 与 Bitcoin 高度。点击右上角的「练习场」，或直接收藏[中文练习场](http://127.0.0.1:5173/?mode=playground&lang=zh-CN)。进入后才加载样例。退出会返回原网络，练习记录随页面关闭或刷新清空。

## 本地运行

在仓库根目录执行以下命令。需要 Node.js 22.12 或更新的 22.x、npm 和 GNU Make。Windows 用户可以在 WSL 中运行。

```sh
make setup-js
cd apps/web
make dev
```

首次安装或锁文件变更后用 `make setup-js` 安装依赖。打开 Vite 打印的地址，通常是[测试网入口](http://127.0.0.1:5173/?lang=zh-CN)。如端口已占用，请将链接中的端口改为终端显示的端口。按 Ctrl+C 停止。下次只需在 `apps/web` 执行 `make dev`。

在同一目录执行 `make check`，离线完成类型检查、lint、测试和生产构建。`dist/` 可由任意本地静态服务器从根路径提供。测试网和练习场共用一次构建。练习不依赖钱包、节点或主办方服务。测试网没有数据时不会自动切到练习场。

## 读取测试网数据

按[网络配置](../../docs/deployment.zh-CN.md)启动需要的只读服务。开发时，Vite 将 `/testnet3/v1/` 转发到 8789 端口的 `/v1/`，将 Testnet4 的 `/v1/` 转发到 8787 端口。正式部署时沿用相同的路径转发，或在构建时分别指定可信的公开服务地址。例如，`VITE_RACE_TESTNET3_URL=http://127.0.0.1:8789 npm run build` 使用本机 Testnet3 服务。跨域服务须允许页面来源访问。构建参数公开可见，不要填写凭据。

- 页面每 20 秒读取一次 `/v1/snapshot`，区分尚未配置部署、暂无赛事、初次同步与连接失败。断线时保留上次核实的 CKB 高度，可点「刷新」重试。Bitcoin 单独标明更新状态。
- 在「历期记录」选择奖池和期号。各期分别展示当时的规则与收款脚本。展开「下注名单」可按入池顺序核对 outpoint，展开「本期下注」还可查看未入池的注单。列表支持翻页。链上记录变化导致游标失效时，页面重新读取第一页。
- 进入「下注记录」，输入 0x 开头的 64 位十六进制 CKB 收款 lock 哈希。查询及停留期间的刷新都会向服务发送这个公开哈希。页面不把它写入导航链接或浏览器存储。清除输入或离开查询页即停止查询该哈希。
- 目标区块结果是暂定观察。实际到账以 CKB 付款输出为准。登记 Testnet3 或 Testnet4 部署且 UniSat 使用同一网络时，页面核对链上状态，通过 UniSat 下注或取回自己的到期注单。主网只读。接口缺少的预告、排行榜和证明状态不会用练习数据补齐。

## 自己下一注

在练习场选中收款地址组，输入金额，点「预览下注」后选「确认模拟下注」。点「下一步」检查收注、封盘、Bitcoin 承诺、目标区块和结算，也可以选「直接看结果」。在「我的下注」中能回到这张练习注单。「再玩一次」重置本次练习。「保存模拟注单」仅保存预览。

| 场次 | 选择与金额 | 模拟结果 |
| --- | --- | --- |
| [1048](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&race=1048) | Kestrel，600 CKB | 分得 2,689.78723404 CKB，扣除本金和网络费后净赚 2,089.78623404 CKB |
| [1048](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&race=1048) | Marlin，300 CKB | Kestrel 胜出，损失本金和网络费共 300.001 CKB |
| [1050](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&race=1050) | 任意组，300 CKB | 没有候选达标，退回 300 CKB，网络费为 0.001 CKB |

每场的模拟目标区块预先固定。1049 场由 Marlin 胜出。每次练习用 10,000 模拟 CKB，最多保留一场自由练习。分奖按[详细设计第 5.2 节](https://github.com/EthanYuan/btc-mining-pool-race/blob/08289ca4cc02c1bcc9a25c412623f4b6e29a316d/docs/design.zh-CN.md)用整数 shannon 计算，分奖时按含历史奖金的总额收取 2%。练习和回放不写入排行榜或测试网记录，也不会签名或广播。

## 场景回放

- [第 1048 场](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&race=1048)是 A 池第 8 期。点「本期详情」追到第 1041 场，查看从第 7 期带入的 39,600 CKB。旧注已经结束，不占第 8 期名额。
- [第 1047 场](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&race=1047)已封盘，等待指定区块。第 1044 场展示该区块没有候选达标时如何退回本期下注。预告场次不能下注。
- [出块走势](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&view=trends)用不同颜色区分收款组。点图例增减对比组，滑动或按左右键核对每段区间。[排行榜](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&view=ranks)可分别查看选项胜率、玩家命中率和已确认奖金。
- 点右上角「场景回放」。宽屏从左栏选场景，窄屏点「切换场景」。选择场景会跳到关键步骤，也可以点击任一步、拖动进度条、前后切换或从头重播。地址栏会保留当前场景和步骤。退出回放回到原场次。
- 从[等待开奖](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&replay=normal&step=await-target)开始，点绿色的「连续播放」按钮，每三秒前进一步。手动切步、操作页面或切换标签页会暂停，播到最后一步自动停止。确认进度的五格只点亮样例里已经出现的后续区块。只有确认分奖后才显示奖杯。
- 倒计时跟随样例时钟。选中的地址组和下注单使用同一种颜色。系统开启「减少动态效果」后，页面会关闭装饰动画和过渡。
- 对照[主办方漏收](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&replay=operator-offline&step=sealed)、[晚一分钟上链](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&replay=late&step=reconcile)和[同时争最后几个名额](http://127.0.0.1:5173/?mode=playground&lang=zh-CN&replay=tie&step=sealed)，查看未入池的原因和退款步骤。模拟断线会暂停页面更新，恢复后追到当前步骤。

倒计时按本页的样例时钟运行。预告需要开局确认，时间到了也不会自动开放。地址、交易引用和核对结论均为演示数据。回放中的比赛独立于排行榜。页面遵循[详细设计第 6 节](https://github.com/EthanYuan/btc-mining-pool-race/blob/08289ca4cc02c1bcc9a25c412623f4b6e29a316d/docs/design.zh-CN.md)。

赛场中没有匹配报告的主办方显示「暂无数据」。点下注单上的「查看模拟报告」可单独查看示例。回放中的模拟主办方使用[独立观察工具的报告](https://github.com/EthanYuan/btc-mining-pool-race/blob/e126ccab33dd6c26e4fc48c25e8d913adc6f0854/tools/omission-report/example/report.json)，两期已封盘，8 笔应入池的下注漏了 1 笔。报告另列超时上链、同一区块名额不足和到期未封盘的情况。该数据只用于演示。

## 选择数据源

| 网络 | 网址参数 | 开发代理 | 构建时指定公开服务地址 |
| --- | --- | --- | --- |
| Testnet3 | `?network=testnet3` | `RACE_TESTNET3_PROXY`（8789） | `VITE_RACE_TESTNET3_URL` |
| Testnet4 | `?network=testnet` 或省略 | `RACE_TESTNET_PROXY`（8787） | `VITE_RACE_FEED_URL` |
| 主网 | `?network=mainnet` | `RACE_MAINNET_PROXY`（8788） | `VITE_RACE_MAINNET_URL` |
