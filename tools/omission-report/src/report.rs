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

// Strings in the templates are authored here. Chain identifiers are escaped separately.
fn tr(zh: &str, en: &str) -> String {
    format!(r#"<span lang="zh-CN">{zh}</span><span lang="en">{en}</span>"#)
}
fn icon(name: &str) -> String {
    format!(r##"<svg class="icon" aria-hidden="true"><use href="#{name}"/></svg>"##)
}
fn short(s: &str) -> String {
    if s.len() <= 20 || !s.is_ascii() {
        return esc(s);
    }
    format!("{}…{}", esc(&s[..10]), esc(&s[s.len() - 8..]))
}
fn rate(v: &Value) -> String {
    v.as_f64()
        .map(|n| match n {
            p if p > 0.0 && p < 0.01 => "&lt;0.01%".into(),
            p if p > 99.99 && p < 100.0 => "&gt;99.99%".into(),
            _ => format!("{n:.2}%"),
        })
        .unwrap_or_else(|| "—".into())
}
fn coins(v: &Value) -> Result<String> {
    let n = text(v)?.parse::<u128>()?;
    let s = format!("{}.{:08}", n / 100_000_000, n % 100_000_000);
    Ok(s.trim_end_matches('0').trim_end_matches('.').to_string())
}
fn stake(v: &Value) -> Result<String> {
    let lo = coins(&v["missed_min_shannons"])?;
    let hi = coins(&v["missed_max_shannons"])?;
    Ok(if lo == hi {
        format!("{lo} CKB")
    } else {
        format!("{lo}–{hi} CKB")
    })
}
fn field(zh: &str, en: &str, value: &Value) -> Result<String> {
    Ok(format!(
        "<dt>{}</dt><dd><code>{}</code></dd>",
        tr(zh, en),
        esc(text(value)?)
    ))
}
fn header(s: &mut String, r: &Value) -> Result<()> {
    let pools = array(&r["pools"])?;
    let source = if r["sample"] == true {
        tr("模拟示例", "Sample data")
    } else {
        tr("独立快照", "Independent snapshot")
    };
    write!(
        s,
        r#"<header><div class="wrap bar">
      <div class="brand">{}<b>Race<span>Observer</span></b></div><span class="tag">{source}</span>
      <div class="tools">
        <button popovertarget="rules">{}<span class="wide">{}</span></button>
        <label class="language"><input type="checkbox" id="english"><span>{}{} </span></label>
        <button class="export" popovertarget="download">{}<span class="wide">{}</span></button>
      </div></div></header>
      <main class="wrap"><div class="heading"><div><h1>{}</h1>
      <button class="operator" popovertarget="snapshot">{} <code>{}</code> {}</button></div>
      <button class="meta" popovertarget="snapshot">{} {} <b>CKB #{}</b> <i></i> {} {}</button></div>"#,
        icon("mark"),
        icon("help"),
        tr("如何计算", "Method"),
        icon("globe"),
        tr("EN", "中文"),
        icon("download-icon"),
        tr("下载数据", "Download"),
        tr("主办方漏单报告", "Operator omissions"),
        icon("fingerprint"),
        r["operator"]
            .as_str()
            .map(short)
            .unwrap_or_else(|| tr("暂无主办方", "No operator")),
        icon("chevron"),
        icon("layers"),
        tr("快照", "Snapshot"),
        r["height"],
        tr(
            &format!("{} 次确认", r["confirmations"]),
            &format!("{} confirmations", r["confirmations"])
        ),
        icon("arrow-up")
    )?;
    write!(
        s,
        r#"<aside id="snapshot" popover><div class="dialog-head"><h2>{}</h2>{}</div>
    <p>CKB #{} · {}</p><dl>"#,
        tr("快照详情", "Snapshot details"),
        close("snapshot"),
        r["height"],
        tr(
            &format!("覆盖 {} 个奖池", pools.len()),
            &format!("Pools covered · {}", pools.len())
        )
    )?;
    if !r["operator"].is_null() {
        s.push_str(&field(
            "主办方锁定脚本哈希",
            "Operator lock hash",
            &r["operator"],
        )?);
    }
    s.push_str(&field(
        "快照区块哈希",
        "Snapshot block hash",
        &r["block_hash"],
    )?);
    s.push_str(&field(
        "网络创世区块哈希",
        "Network genesis hash",
        &r["genesis"],
    )?);
    for pool in pools {
        s.push_str(&field("奖池脚本哈希", "Pool type script hash", pool)?);
    }
    s.push_str("</dl></aside>");
    Ok(())
}
fn close(id: &str) -> String {
    format!(
        r#"<button popovertarget="{id}" popovertargetaction="hide">{}<span class="sr">{}</span></button>"#,
        icon("x"),
        tr("关闭", "Close")
    )
}

// Small reports get one block per expected slot. For large reports draw the
// exact fraction on one continuous bar instead of rounding it to a few blocks.
fn graphic(s: &mut String, expected: u64, missed: u64) -> Result<()> {
    if expected == 0 {
        write!(
            s,
            r#"<div class="quiet">{}{}</div>"#,
            icon("layers"),
            tr("等待可统计的下注", "Waiting for eligible bets")
        )?;
        return Ok(());
    }
    s.push_str(r#"<figure>"#);
    if expected <= 10 {
        s.push_str(r#"<svg class="chain" viewBox="0 0 660 282" aria-hidden="true">"#);
        s.push_str(include_str!("chain.svg"));
        let gap = (565.0 / (expected.saturating_sub(1).max(1) as f64)).min(86.0);
        let size = gap / 80.0;
        let first = (expected - missed).div_ceil(2);
        for i in 0..expected {
            let dx = (i as f64 - (expected - 1) as f64 / 2.0) * gap;
            let (x, y) = (330.0 + dx, 132.0 - dx * 0.176);
            let kind = if (first..first + missed).contains(&i) {
                "gap"
            } else {
                "solid"
            };
            write!(
                s,
                r##"<use href="#{kind}" transform="translate({x:.2} {y:.2}) scale({size:.3})"/>"##
            )?;
        }
        s.push_str("</svg>");
    } else {
        let width = missed as f64 * 100.0 / expected as f64;
        write!(
            s,
            r#"<div class="distribution"><strong>{}</strong><div><i style="width:{width}%"></i></div></div>"#,
            tr(
                &format!("应入池 {expected} 笔"),
                &format!("{expected} expected bets")
            )
        )?;
    }
    let covered = expected - missed;
    write!(
        s,
        r#"<figcaption><span>{} <b>{covered}</b></span><span>{} <b>{missed}</b></span></figcaption></figure>"#,
        tr("未漏单", "Accounted for"),
        tr("漏单", "Missed")
    )?;
    Ok(())
}
fn overview(s: &mut String, t: &Value) -> Result<()> {
    let n = t["expected"].as_u64().ok_or("missing denominator")?;
    let missed = t["missed"].as_u64().ok_or("missing count")?;
    let sealed = &t["sealed"];
    write!(
        s,
        r#"<section class="hero"><div class="metric"><div class="eyebrow">{}<i></i>{}</div>"#,
        tr("漏单率", "Omission rate"),
        tr(
            &format!("已封盘 {sealed} 期"),
            &format!("Sealed rounds · {sealed}")
        )
    )?;
    if n == 0 {
        write!(
            s,
            r#"<strong class="no-data">{}</strong><p>{}</p>"#,
            tr("暂无数据", "No data"),
            tr(
                "已封盘的期次里还没有应入池的下注。",
                "No bets were due a place in a sealed round."
            )
        )?;
    } else {
        let pct = rate(&t["rate_percent"]);
        let digits = pct
            .trim_end_matches('%')
            .trim_end_matches('0')
            .trim_end_matches('.');
        let compact = if digits.len() > 5 { " compact" } else { "" };
        let sentence = if missed > 0 {
            tr(
                &format!("{n} 笔应入池，<b>漏了 {missed} 笔</b>"),
                &format!("<b>{missed} missed</b> out of {n} expected bets"),
            )
        } else {
            tr(
                &format!("{n} 笔应入池，未发现漏单"),
                &format!("No omissions among {n} expected bets"),
            )
        };
        write!(
            s,
            r#"<strong class="rate{compact}" title="{pct}">{digits}<span>%</span></strong><p>{sentence}</p>"#
        )?;
        if missed > 0 {
            write!(
                s,
                r##"<div class="action"><button popovertarget="omissions">{} {}</button>
              <span>{} <b>{}</b></span></div>"##,
                tr("查看漏单", "Inspect omissions"),
                icon("arrow-up"),
                tr("涉及注额", "Stake affected"),
                stake(t)?
            )?;
        }
    }
    s.push_str("</div>");
    graphic(s, n, missed)?;
    s.push_str("</section>");
    Ok(())
}

fn title(p: &Value) -> String {
    let id = &p["period"];
    let label = p["pool_label"].as_str().unwrap_or("");
    tr(
        &format!("{label} 第 {id} 期"),
        &format!("{label} Round {id}"),
    )
}
fn result(p: &Value) -> Result<(&'static str, String)> {
    Ok(match text(&p["status"])? {
        "pending" => ("idle", tr("进行中", "In progress")),
        "unsealed" => ("idle", tr("到期未封盘", "Never sealed")),
        "sealed" if p["rate_percent"].is_null() => ("idle", tr("暂无数据", "No data")),
        "sealed" if p["missed"] == 0 => ("good", tr("未发现漏单", "None missed")),
        "sealed" => (
            "bad",
            tr(
                &format!("漏了 {} 笔", p["missed"]),
                &format!("{} missed", p["missed"]),
            ),
        ),
        _ => return Err("unknown round status".into()),
    })
}
fn navigation(s: &mut String, rows: &[Value], default: usize, multi: bool) -> Result<()> {
    write!(
        s,
        r#"<div class="side"><h2>{} <small>{}</small></h2><nav>"#,
        tr("逐期核对", "Rounds"),
        rows.len()
    )?;
    for (i, p) in rows.iter().enumerate() {
        let id = i + 1;
        let (tone, verdict) = result(p)?;
        let current = if i == default { " default" } else { "" };
        let pct = rate(&p["rate_percent"]);
        let pool = if multi {
            format!("<code>{}</code>", short(text(&p["pool"])?))
        } else {
            String::new()
        };
        write!(
            s,
            r##"<a class="round {tone}{current}" href="#round-{id}">
          <span class="row"><strong>{}</strong><b>{pct}</b></span>
          <span class="row"><span>BTC #{}</span><span class="status">{verdict}</span></span>{pool}</a>"##,
            title(p),
            p["target"]
        )?;
    }
    s.push_str("</nav></div>");
    Ok(())
}
fn explanation(p: &Value, ambiguous: bool) -> Result<String> {
    let n = &p["expected"];
    let m = &p["missed"];
    let tied = &p["tie_excess"];
    Ok(match text(&p["status"])? {
        "pending" => tr("还未到封盘期限，暂不计入漏单率。","The sealing deadline has not passed. This round is excluded for now."),
        "unsealed" => tr("已过期限，主办方没有封盘。这一期不计入漏单率。","The operator did not seal by the deadline. This round is excluded."),
        _ if p["rate_percent"].is_null() => tr("没有应入池的下注，不计入漏单率。","No bets were due a place. This round is excluded."),
        _ if ambiguous => tr(&format!("应入池 {n} 笔，漏了 {m} 笔。同一块里有多笔下注争最后的名额，部分漏单无法确定具体是哪一笔。涉及注额为 {}。",stake(p)?),&format!("Expected bets · {n}. Missed · {m}. Some bets competed for the last places in one block. Individual omissions within that tie cannot be identified. Stake affected · {}.",stake(p)?)),
        _ if p["missed"] != 0 => tr(&format!("应入池 {n} 笔，漏了 {m} 笔，涉及 {}。",stake(p)?),&format!("Expected bets · {n}. Missed · {m}. Stake affected · {}.",stake(p)?)),
        _ if p["tie_excess"] != 0 => tr(&format!("同一块里有 {tied} 笔下注因名额已满而落选，不算漏单。"),&format!("{tied} bets shared the cutoff block and fell outside the seat limit. They do not count as omissions.")),
        _ => tr(&format!("应入池的 {n} 笔下注都在封盘名单里。"),&format!("All {n} expected bets are on the sealed roster.")),
    })
}
fn related(e: &Value) -> bool {
    matches!(e["status"].as_str(), Some("missed" | "ambiguous"))
}

// Group the relevant receipts by round. In a cutoff tie the count is known
// even when the particular omitted bet is not, so keep the candidates distinct.
fn omissions(s: &mut String, rows: &[Value], multi: bool) -> Result<()> {
    write!(s,r#"<aside id="omissions" popover>
      <div class="dialog-head"><h2>{}{}</h2>{}</div>
      <p>{}</p>"#,icon("flag"),tr("漏单清单","Missed bets"),close("omissions"),
      tr("按上链顺序应该入池，却没进封盘名单，就算漏单。即使后来退了款，记录也会保留。","These places were due to eligible bets in block order but were missed at sealing. Later refunds do not change the record."))?;
    for p in rows
        .iter()
        .filter(|p| p["missed"].as_u64().is_some_and(|m| m > 0))
    {
        let bets = array(&p["evidence"])?;
        let ambiguous = bets.iter().any(|e| e["status"] == "ambiguous");
        write!(
            s,
            r#"<section><h3>{} <small>BTC #{}</small></h3>"#,
            title(p),
            p["target"]
        )?;
        if multi {
            write!(s, "<code>{}</code>", esc(text(&p["pool"])?))?;
        }
        write!(s, "<p>{}</p>", explanation(p, ambiguous)?)?;
        for e in bets.iter().filter(|b| related(b)) {
            let point = text(&e["outpoint"])?;
            let label = if e["status"] == "ambiguous" {
                tr("无法逐笔判定", "Unresolved tie")
            } else {
                tr("确定漏单", "Missed")
            };
            write!(
                s,
                r#"<details class="issue"><summary><span>{label} · CKB #{}</span><b>{} CKB</b>{}</summary>
              <div class="ref">{}<code>{}</code></div></details>"#,
                e["height"],
                coins(&e["stake_shannons"])?,
                icon("chevron"),
                tr(
                    "完整交易哈希与输出序号",
                    "Transaction hash and output index"
                ),
                esc(point)
            )?;
        }
        s.push_str("</section>");
    }
    s.push_str("</aside>");
    Ok(())
}
fn bands(s: &mut String, r: &Value) -> Result<()> {
    let t = &r["summary"];
    let source = "https://github.com/Chengxing-Alter-Ego/btc-mining-pool-race/tree/feat/race-live-panel/tools/omission-report";
    write!(s,r#"<section class="bands"><h2>{}<a href="{source}" rel="noreferrer">{} ↗</a></h2><p>{}</p><section>"#,tr("下注提前量","Bet lead time"),tr("在 GitHub 查看源码并自行复核","Reproduce on GitHub"),tr("按下注上链时间距收注截止的间隔分组。先按整期分配名额，再统计各组漏单数和应入围数。破折号表示暂无样本。","Time from the Bet block to betting close. Places are allocated before grouping. Each row shows missed / expected. A dash means no sample."))?;
    for (v, (zh, en)) in array(&t["lead"])?.iter().zip([
        ("至少 10 分钟", "10 min or more"),
        ("5 至不足 10 分钟", "5 to &lt;10 min"),
        ("1 至不足 5 分钟", "1 to &lt;5 min"),
        ("最后 1 分钟", "Last minute"),
    ]) {
        write!(
            s,
            "<div>{}<strong>{}</strong><span>{} / {}</span></div>",
            tr(zh, en),
            rate(&v["rate_percent"]),
            v["missed"],
            v["expected"]
        )?;
    }
    write!(
        s,
        r#"</section><div class="exceptions"><b>{} {}</b><span>{} {}</span><span>{} {}</span><span>{} {}</span></div>"#,
        tr("到期未封盘", "Never sealed"),
        t["unsealed"],
        tr("同高落选", "Tied out"),
        t["tie_excess"],
        tr("迟到", "Late"),
        t["late"],
        tr("进行中", "Pending"),
        t["pending"]
    )?;
    s.push_str(r#"<div class="exceptions">"#);
    for (i, p) in array(&r["periods"])?.iter().enumerate() {
        if p["status"] == "unsealed"
            || p["tie_excess"].as_u64().unwrap_or(0) > 0
            || p["late"].as_u64().unwrap_or(0) > 0
            || p["missed"].as_u64().unwrap_or(0) > 0
        {
            write!(
                s,
                r##"<a href="#round-{}">{} · {} · BTC #{} ↘</a>"##,
                i + 1,
                title(p),
                short(text(&p["pool"])?),
                p["target"]
            )?;
        }
    }
    s.push_str("</div>");
    if let Some(ms) = r["median_ms"].as_u64() {
        write!(
            s,
            "<p>{} · {} · {}</p>",
            tr("快照区块中位时间", "Median block time"),
            utc(ms)?,
            tr(
                "按首次封盘名单核对，无法据此推断动机。",
                "The first sealed roster determines the result. Intent cannot be inferred."
            )
        )?;
    }
    s.push_str("</section>");
    Ok(())
}
// Convert a block timestamp to UTC without a browser clock or JavaScript.
fn utc(ms: u64) -> Result<String> {
    let mut day = ms / 86_400_000;
    let mut year = 1970;
    let leap = |y: u64| y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    loop {
        if year > 9999 {
            return Err("timestamp out of range".into());
        }
        let days = 365 + u64::from(leap(year));
        if day < days {
            break;
        }
        day -= days;
        year += 1;
    }
    let mut month = 1;
    for days in [
        31,
        28 + u64::from(leap(year)),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ] {
        if day < days {
            break;
        }
        day -= days;
        month += 1;
    }
    let secs = ms / 1000 % 86400;
    Ok(format!(
        "{year}-{month:02}-{:02} {:02}:{:02}:{:02}.{:03} UTC",
        day + 1,
        secs / 3600,
        secs / 60 % 60,
        secs % 60,
        ms % 1000
    ))
}
fn interval(at: &Value, start: u64) -> String {
    let Some(at) = at.as_u64() else {
        return "—".into();
    };
    let ms = at.abs_diff(start);
    format!(
        "{}{}m {:02}.{:03}s",
        if at < start { "−" } else { "" },
        ms / 60000,
        ms / 1000 % 60,
        ms % 1000
    )
}
fn receipt(s: &mut String, e: &Value, p: &Value, explorer: &str) -> Result<()> {
    let (tone, name, zh, en) = match text(&e["status"])? {
        "missed" => ("bad", "flag", "漏单", "Missed"),
        "included" => ("good", "check", "已入池", "Included"),
        "late" => ("idle", "clock", "迟到", "Late"),
        "ineligible" => ("idle", "x", "不合格", "Ineligible"),
        "excess" => ("idle", "x", "名额已满", "Over cap"),
        "tie" => ("idle", "x", "同块落选", "Tied out"),
        "ambiguous" => ("uncertain", "help", "无法逐笔判定", "Unresolved tie"),
        "collected" => ("idle", "clock", "已收取", "Collected"),
        "not_sealed" => ("idle", "clock", "未封盘", "Unsealed"),
        _ => return Err("unknown bet status".into()),
    };
    let point = text(&e["outpoint"])?;
    let ms = e["time_ms"].as_u64().ok_or("missing Bet timestamp")?;

    let mut timing = format!(
        r#"<p class="timing">{} {}<br>{} {} · {} {} · {} {}</p>"#,
        tr("上链", "Mined"),
        utc(ms)?,
        tr("距收注截止", "To close"),
        interval(&p["cutoff_ms"], ms),
        tr("距预定封盘", "To scheduled seal"),
        interval(&p["scheduled_ms"], ms),
        tr("距实际封盘", "To actual seal"),
        interval(&p["sealed_ms"], ms)
    );
    if !explorer.is_empty() {
        let hash = esc(point.split(':').next().unwrap_or_default());
        write!(
            timing,
            r#"<a rel="noreferrer" href="{explorer}{hash}">{} ↗</a>"#,
            tr("查看下注交易", "View Bet transaction")
        )?;
    }
    write!(
        s,
        r#"<details class="bet {tone}"><summary class="cells">
        <span class="status">{}{}</span><code>{}</code><span class="height">#{}</span><b>{}</b>{}</summary>
        <div class="ref">CKB #{} · {} <code>{}</code>{timing}</div></details>"#,
        icon(name),
        tr(zh, en),
        short(point),
        e["height"],
        coins(&e["stake_shannons"])?,
        icon("chevron"),
        e["height"],
        tr(
            "完整交易哈希与输出序号",
            "Transaction hash and output index"
        ),
        esc(point)
    )?;
    Ok(())
}
fn period(s: &mut String, p: &Value, id: usize, current: bool, explorer: &str) -> Result<()> {
    let mut bets = array(&p["evidence"])?.iter().collect::<Vec<_>>();
    bets.sort_by_key(|b| {
        (
            match b["status"].as_str() {
                Some("missed") => 0,
                Some("ambiguous") => 1,
                _ => 2,
            },
            b["height"].as_u64(),
        )
    });
    let ambiguous = bets.iter().any(|b| b["status"] == "ambiguous");
    let flagged = bets.iter().filter(|b| related(b)).count();
    let (tone, _) = result(p)?;
    let initial = if current { " default" } else { "" };
    let state = if p["status"] == "sealed" {
        tr("已封盘", "Sealed")
    } else {
        result(p)?.1
    };
    write!(
        s,
        r#"<article id="round-{id}" class="panel{initial}"><div class="panel-head">
      <h2>{} <small>{state}</small></h2>
      <button popovertarget="proof-{id}">{}{} {}</button></div>
      <div class="note {tone}">{}{}</div>"#,
        title(p),
        icon("link"),
        tr("链上凭据", "Chain records"),
        icon("arrow-up"),
        icon(match tone {
            "bad" => "flag",
            "good" => "check",
            _ => "clock",
        }),
        explanation(p, ambiguous)?
    )?;
    write!(
        s,
        r#"<div class="list-heading"><h3>{} <small><span class="subset">{flagged} / </span>{}</small></h3>"#,
        tr("下注明细", "Bet records"),
        bets.len()
    )?;
    if tone == "bad" {
        let filter = if ambiguous {
            tr("只看相关下注", "Related bets only")
        } else {
            tr("只看漏单", "Missed only")
        };
        write!(
            s,
            r#"<label class="filter"><input type="checkbox"><i></i>{filter}</label>"#
        )?;
    }
    write!(
        s,
        r#"</div><div class="bets"><div class="columns cells"><span>{}</span><span>{}</span><span class="height">{}</span><span>{}</span></div>"#,
        tr("结果", "Result"),
        tr("下注凭据", "Bet outpoint"),
        tr("CKB 区块", "CKB block"),
        tr("注额 (CKB)", "Stake (CKB)")
    )?;
    if bets.is_empty() {
        write!(
            s,
            r#"<p class="empty">{}</p>"#,
            tr("这一期尚无下注记录", "No bets recorded for this round")
        )?;
    }
    for e in bets {
        receipt(s, e, p, explorer)?;
    }
    write!(s, r#"</div><div class="counts">"#)?;
    for (key, zh, en) in [
        ("eligible", "合格", "Eligible"),
        ("collected", "已收取", "Collected"),
        ("late", "迟到", "Late"),
        ("tie_excess", "同块落选", "Tied out"),
        ("other_excess", "超出名额", "Over cap"),
        ("ineligible", "不合格", "Ineligible"),
    ] {
        if p[key].is_null() || (p[key] == 0 && !matches!(key, "collected" | "eligible")) {
            continue;
        }
        write!(s, "<span>{} <b>{}</b></span>", tr(zh, en), p[key])?;
    }
    write!(
        s,
        r#"</div><aside id="proof-{id}" popover><div class="dialog-head"><h2>{} · {}</h2>{}</div>
      <p>{} BTC #{}</p><dl>{}{}"#,
        title(p),
        tr("链上凭据", "Chain records"),
        close(&format!("proof-{id}")),
        tr("目标区块", "Target block"),
        p["target"],
        field("奖池脚本哈希", "Pool type script hash", &p["pool"])?,
        field("开局交易", "Opening transaction", &p["open_tx"])?
    )?;
    if !p["seal_tx"].is_null() {
        s.push_str(&field(
            "首次封盘交易",
            "First seal transaction",
            &p["seal_tx"],
        )?);
    }
    s.push_str("</dl></aside></article>");
    Ok(())
}

pub fn render(r: &Value) -> Result<String> {
    let mut s = String::from(include_str!("head.html"));
    s.push_str(include_str!("report.css"));
    let rows = array(&r["periods"])?;
    let first = rows
        .iter()
        .position(|p| p["missed"].as_u64().is_some_and(|m| m > 0));
    let default = first.unwrap_or(0);
    // The URL fragment selects a round, including when the HTML is opened from disk.
    for id in 1..=rows.len() {
        writeln!(
            s,
            r##".review:has(#round-{id}:target) a[href="#round-{id}"]{{border-color:var(--mint);background:var(--active)}}"##
        )?;
    }
    s.push_str(include_str!("icons.html"));
    header(&mut s, r)?;
    let t = &r["summary"];
    overview(&mut s, t)?;
    bands(&mut s, r)?;
    if first.is_some() {
        omissions(&mut s, rows, array(&r["pools"])?.len() > 1)?;
    }
    if rows.is_empty() {
        write!(
            s,
            r#"<p class="empty">{}</p>"#,
            tr("快照中没有可核对的期次。", "No rounds in this snapshot.")
        )?;
    } else {
        s.push_str(r#"<section class="review">"#);
        navigation(&mut s, rows, default, array(&r["pools"])?.len() > 1)?;
        s.push_str(r#"<div class="panels">"#);
        let testnet: Value =
            serde_json::from_str(include_str!("../../../deployments/testnet3.json"))?;
        for (i, p) in rows.iter().enumerate() {
            let explorer = if r["genesis"] == testnet["ckbGenesis"] {
                "https://pudge.explorer.nervos.org/transaction/"
            } else {
                ""
            };
            period(&mut s, p, i + 1, i == default, explorer)?;
        }
        s.push_str("</div></section>");
    }
    write!(
        s,
        r#"<footer><div>{} <span>{} <b>{}</b></span><span>{} <b>{}</b></span><span>{} <b>{}</b></span><span>{} <b>{}</b></span></div>
        <button popovertarget="rules">{} {}</button></footer>"#,
        icon("layers"),
        tr("进行中", "Open"),
        t["pending"],
        tr("到期未封盘", "Never sealed"),
        t["unsealed"],
        tr("迟到（已封盘）", "Late in sealed rounds"),
        t["late"],
        tr("同块落选", "Tied out"),
        t["tie_excess"],
        tr("统计范围与说明", "Method and coverage"),
        icon("arrow-up")
    )?;
    s.push_str(include_str!("dialogs.html"));
    Ok(s)
}
