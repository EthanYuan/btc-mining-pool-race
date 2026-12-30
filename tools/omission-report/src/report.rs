use crate::{
    wire::{array, text},
    Result,
};
use serde_json::Value;
use std::fmt::Write;

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
fn rate(v: &Value) -> String {
    v.as_f64()
        .map(|n| format!("{n:.2}%"))
        .unwrap_or_else(|| "—".into())
}
fn number(v: &Value) -> String {
    v.as_u64()
        .map(|n| n.to_string())
        .unwrap_or_else(|| "—".into())
}
fn coins(v: &Value) -> Result<String> {
    let n = text(v)?.parse::<u128>()?;
    let s = format!("{}.{:08}", n / 100_000_000, n % 100_000_000);
    Ok(s.trim_end_matches('0').trim_end_matches('.').to_string())
}
fn range(v: &Value) -> Result<String> {
    if v["missed_min_shannons"].is_null() {
        return Ok("—".into());
    }
    let lo = coins(&v["missed_min_shannons"])?;
    let hi = coins(&v["missed_max_shannons"])?;
    Ok(if lo == hi { lo } else { format!("{lo}–{hi}") })
}
fn label(v: &Value) -> Result<&'static str> {
    Ok(match text(v)? {
        "sealed" => "Sealed · 已封盘",
        "unsealed" => "Unsealed · 到期未封盘",
        "pending" => "Open · 尚未到期",
        "included" => "Included · 已入围",
        "missed" => "Missed · 漏单",
        "ineligible" => "Ineligible · 不合格",
        "late" => "Late · 迟到",
        "excess" => "Over cap · 超额",
        "tie" => "Boundary tie · 同高落选",
        "ambiguous" => "Unresolved tie · 同高无法逐笔判定",
        "not_sealed" => "Unsealed · 未封盘",
        "collected" => "Collected · 已归集",
        _ => return Err("unknown status".into()),
    })
}
pub fn render(r: &Value) -> Result<String> {
    let mut s = String::from(include_str!("head.html"));
    let t = &r["summary"];
    let badge = if r["sample"] == true {
        "SYNTHETIC EXAMPLE · 模拟示例，非真实主办方"
    } else {
        "INDEPENDENT SNAPSHOT · 第三方快照"
    };
    write!(
        s,
        r#"<header><b>RACE &nbsp; / &nbsp; OBSERVER</b><strong>{badge}</strong></header>
 <h1>Bet omissions <span>漏单记录</span></h1><div class="id">Operator · 主办方 lock hash<br><code>{}</code></div>
 <section><div><small>Omission rate · 漏单率</small><em>{}</em><p>{} / {} · 漏单份数 / 应入围份数</p></div>
 <div><small>Stake affected · 涉及注额</small><h2>{} CKB</h2><p>Not a loss estimate · 非损失金额</p></div>
 <div><small>Periods · 期数</small><h2>{} sealed</h2><p>未封盘 {} &nbsp; 进行中 {}</p></div></section>
 <p>Only confirmed, sealed periods count. The denominator is the sum of eligible slots across those periods. An empty sample has no rate.</p>
 <p>只统计已确认封盘的期次。以各期合格注数与名额上限的较小值为分母，跨期合计后计算。没有样本时显示横线。迟到 {} 份，同高正常落选 {} 份，均单列。</p>
 <h3>Period evidence · 逐期凭据</h3>"#,
        esc(r["operator"]
            .as_str()
            .unwrap_or("No confirmed rounds · 暂无数据")),
        rate(&t["rate_percent"]),
        t["missed"],
        t["expected"],
        range(t)?,
        t["sealed"],
        t["unsealed"],
        t["pending"],
        t["late"],
        t["tie_excess"]
    )?;
    for v in array(&r["periods"])? {
        write!(
            s,
            r#"<details><summary><b>#{}</b><span>BTC {}</span><span>{}</span><strong>{} &nbsp; {} / {}</strong></summary>
  <p>Eligible · 合格 {} &nbsp; Collected · 归集 {} &nbsp; Tied out · 同高落选 {} &nbsp; Late · 迟到 {} &nbsp; Missed stake · 漏单注额 {} CKB</p>
  <div class="id">Pool <code>{}</code><br>Open <code>{}</code><br>Seal <code>{}</code></div>
  <div class="list"><table><thead><tr><th>Height · 高度</th><th>Outpoint · 下注引用</th><th>CKB</th><th>Status · 状态</th></tr></thead><tbody>"#,
            v["period"],
            v["target"],
            label(&v["status"])?,
            rate(&v["rate_percent"]),
            number(&v["missed"]),
            v["expected"],
            v["eligible"],
            v["collected"],
            number(&v["tie_excess"]),
            v["late"],
            range(v)?,
            esc(text(&v["pool"])?),
            esc(text(&v["open_tx"])?),
            esc(v["seal_tx"].as_str().unwrap_or("—"))
        )?;
        for e in array(&v["evidence"])? {
            write!(
                s,
                "<tr><td>{}</td><td><code>{}</code></td><td>{}</td><td>{}</td></tr>",
                e["height"],
                esc(text(&e["outpoint"])?),
                coins(&e["stake_shannons"])?,
                label(&e["status"])?
            )?;
        }
        s.push_str("</tbody></table></div></details>");
    }
    write!(
        s,
        r#"<h3>Method &amp; coverage · 口径与覆盖范围</h3>
 <p>Allocate places by creation height. At the last height that fits, report a shortfall without attributing it to a particular tied bet. Counts cannot prove intent or completeness of the data source.</p>
 <p>按生成高度依次分配名额。同高超额时只统计可确定的缺口，无法区分具体下注时列出金额区间。未封盘期单列。报告仅覆盖所列池和数据源，无法据此判断主观意图。</p>
 <div class="id">CKB #{} · {} confirmations · {} pools<br>Block <code>{}</code><br>Genesis <code>{}</code></div>
 <footer><a href="report.json">Report JSON · 统计</a><a href="evidence.json">Replay data · 复算数据</a></footer></main></body></html>"#,
        r["height"],
        r["confirmations"],
        array(&r["pools"])?.len(),
        esc(text(&r["block_hash"])?),
        esc(text(&r["genesis"])?)
    )?;
    Ok(s)
}
