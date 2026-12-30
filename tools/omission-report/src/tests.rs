use crate::{audit::summarize, report::render, sample::snapshot};
use serde_json::json;
#[test]
fn r68_five_for_three_is_not_two_omissions() {
    let report = summarize(&snapshot()).unwrap();
    let tie = &report["periods"][1];
    assert_eq!(tie["expected"], 3);
    assert_eq!(tie["missed"], 0);
    assert_eq!(tie["tie_excess"], 2);
}
#[test]
fn r135_count_spent_bets_and_weight_by_slots() {
    let r = summarize(&snapshot()).unwrap();
    assert_eq!(r["summary"]["missed"], 1);
    assert_eq!(r["summary"]["expected"], 8);
    assert_eq!(r["summary"]["rate_percent"], 12.5);
    assert_eq!(r["summary"]["unsealed"], 1);
    assert_eq!(r["summary"]["late"], 1);
    assert_eq!(r["periods"][0]["missed_min_shannons"], "60000000000");
    let html = render(&r).unwrap();
    assert!(html.contains("12.50%") && html.contains("示例"));
}
#[test]
fn uncertain_evidence_must_not_be_published_as_zero() {
    let mut s = snapshot();
    s["events"] = json!([]);
    let r = summarize(&s).unwrap();
    assert!(r["summary"]["rate_percent"].is_null());
    let mut s = snapshot();
    let item = s["events"][1].clone();
    s["events"].as_array_mut().unwrap().insert(2, item);
    assert!(summarize(&s).is_err());
    let mut s = snapshot();
    s["events"].as_array_mut().unwrap().remove(0);
    assert!(summarize(&s).is_err());
}

#[test]
fn omitted_earlier_bets_take_precedence_over_later_collections() {
    let mut s = snapshot();
    // A second omitted bet at the earlier height displaces the last slot.
    let mut more = s["events"][2].clone();
    more["index"] = json!(2);
    more["tx"]["hash"] = json!(crate::wire::hex0(&[99; 32]));
    more["tx"]["outputs"][0]["capacity"] = json!("0x6fc23ac00");
    s["events"].as_array_mut().unwrap().insert(3, more);
    let r = summarize(&s).unwrap();
    let a = &r["periods"][0];
    assert_eq!(a["missed"], 2);
    assert_eq!(a["expected"], 5);
    assert_eq!(a["missed_min_shannons"], "90000000000");
}
#[test]
fn multi_pool_reports_reject_duplicate_scripts() {
    let s = snapshot();
    let mut many = s.clone();
    many["pools"] = json!([s, s]);
    assert!(summarize(&many).is_err());
    let mut empty = s.clone();
    empty["events"] = json!([]);
    let mut other = empty.clone();
    other["type_script"]["args"] = json!(crate::wire::hex0(&[7; 32]));
    many["pools"] = json!([empty, other]);
    assert!(summarize(&many).unwrap()["summary"]["rate_percent"].is_null());
}
#[test]
fn wrong_proxy_missing_input_and_broken_encoding_stop_replay() {
    for path in [
        "/events/1/tx/outputs/0/lock/args",
        "/events/7/tx/inputs/0/previous_output/tx_hash",
        "/events/0/tx/outputs_data/0",
    ] {
        let mut s = snapshot();
        *s.pointer_mut(path).unwrap() = json!("0x00");
        assert!(summarize(&s).is_err(), "{path}");
    }
}

#[test]
fn r73_cutoff_ties_bound_the_amount_without_naming_a_loser() {
    let mut s = snapshot();
    for index in 2..=3 {
        let mut b = s["events"][4].clone();
        b["index"] = json!(index);
        b["tx"]["hash"] = json!(crate::wire::hex0(&[100 + index as u8; 32]));
        b["tx"]["outputs"][0]["capacity"] = json!(format!(
            "0x{:x}",
            if index == 2 {
                30_000_000_000u64
            } else {
                90_000_000_000u64
            }
        ));
        s["events"].as_array_mut().unwrap().insert(3 + index, b);
    }
    let r = summarize(&s).unwrap();
    let a = &r["periods"][0];
    assert_eq!(a["missed"], 2);
    assert_eq!(a["missed_min_shannons"], "90000000000");
    assert_eq!(a["missed_max_shannons"], "150000000000");
    let page = render(&r).unwrap();
    assert!(page.contains("900–1500 CKB") && page.contains("无法确定具体是哪一笔"));
    assert_eq!(
        a["evidence"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|v| v["status"] == "ambiguous")
            .count(),
        2
    );
}
#[test]
fn r76_open_periods_are_not_scored_as_unsealed_or_clean() {
    let mut s = snapshot();
    s["median_ms"] = json!(31_000_000);
    let r = summarize(&s).unwrap();
    assert_eq!(r["summary"]["pending"], 1);
    assert_eq!(r["summary"]["unsealed"], 0);
    assert!(r["periods"][2]["missed"].is_null());
}
#[test]
fn r79_reject_a_legacy_config_and_incomplete_roster() {
    let mut s = snapshot();
    let raw = crate::wire::bytes(&s["events"][0]["tx"]["outputs_data"][0]).unwrap();
    let mut old = raw.clone();
    let config = 1 + u32::from_le_bytes(raw[21..25].try_into().unwrap()) as usize;
    let version =
        config + u32::from_le_bytes(raw[config + 4..config + 8].try_into().unwrap()) as usize;
    assert_eq!(old[version], 4);
    old[version] = 3;
    s["events"][0]["tx"]["outputs_data"][0] = json!(crate::wire::hex0(&old));
    assert!(summarize(&s).is_err());
    let mut s = snapshot();
    s["events"].as_array_mut().unwrap().remove(1);
    assert!(summarize(&s).is_err());
}

#[test]
fn refuse_to_score_a_modified_seal_or_invalid_mixed_spend() {
    let mut s = snapshot();
    // Spending another Bet while sealing is outside the v4 transition rules.
    let omitted = s["events"][9]["tx"]["inputs"][0].clone();
    s["events"][8]["tx"]["inputs"]
        .as_array_mut()
        .unwrap()
        .push(omitted);
    s["events"].as_array_mut().unwrap().remove(9);
    assert!(summarize(&s).is_err());
    let mut s = snapshot();
    // A second seal must never replace the first one.
    s["events"][10]["tx"]["outputs_data"] = s["events"][8]["tx"]["outputs_data"].clone();
    s["events"].as_array_mut().unwrap().truncate(11);
    assert!(summarize(&s).is_err());
}

#[test]
fn require_a_complete_opening_when_there_are_bets() {
    let mut s = snapshot();
    let bet = s["events"][1].clone();
    s["events"] = json!([bet]);
    assert!(summarize(&s).is_err());
}

#[test]
fn r135_report_connects_the_rate_to_individual_receipts_offline() {
    let r = summarize(&snapshot()).unwrap();
    let page = render(&r).unwrap();
    assert!(page.contains("8 笔应入池") && page.contains("漏了 1 笔"));
    assert!(page.contains("600 CKB") && page.contains("模拟示例"));
    assert!(page.contains("lang=\"en\"") && page.contains("Omission rate"));
    assert!(page.contains("href=\"report.json\"") && page.contains("href=\"evidence.json\""));
    assert!(page.contains("default-src 'none'") && !page.contains("<script"));
    assert!(page.contains("href=\"#round-1\""));
    for row in r["periods"].as_array().unwrap() {
        for bet in row["evidence"].as_array().unwrap() {
            assert!(page.contains(bet["outpoint"].as_str().unwrap()));
        }
    }
}

#[test]
fn r76_no_sample_is_distinct_from_zero_omissions() {
    let mut s = snapshot();
    s["events"] = json!([]);
    s["sample"] = json!(false);
    let page = render(&summarize(&s).unwrap()).unwrap();
    assert!(page.contains("暂无数据") && page.contains("No data"));
    assert!(!page.contains("0.00%") && !page.contains("模拟示例"));
    assert!(!page.contains("href=\"#round-1\"") && !page.contains("0 CKB"));
}

#[test]
fn r68_r76_rounds_show_separate_outcomes_and_opening_references() {
    let mut s = snapshot();
    let page = render(&summarize(&s).unwrap()).unwrap();
    assert!(page.contains("同一块") && page.contains("名额") && page.contains("到期未封盘"));
    assert!(page.contains("未发现漏单") && page.contains("不计入漏单率"));
    s["median_ms"] = json!(31_000_000);
    let r = summarize(&s).unwrap();
    let page = render(&r).unwrap();
    assert!(page.contains("进行中") && page.contains("未到封盘期限"));
    for round in r["periods"].as_array().unwrap() {
        assert!(page.contains(round["open_tx"].as_str().unwrap()));
    }
}

#[test]
fn r71_r73_omission_list_collects_every_affected_round_only() {
    let mut r = summarize(&snapshot()).unwrap();
    let mut extra = r["periods"][0].clone();
    extra["period"] = json!(4);
    r["periods"].as_array_mut().unwrap().push(extra);
    let page = render(&r).unwrap();
    let modal = page
        .split_once("<aside id=\"omissions\"")
        .unwrap()
        .1
        .split_once("</aside>")
        .unwrap()
        .0;
    assert!(modal.contains("第 1 期") && modal.contains("第 4 期"));
    assert!(!modal.contains("第 2 期") && !modal.contains("第 3 期"));
    assert!(modal.contains("CKB #103") && modal.contains("600 CKB"));
    assert!(!modal.contains(r["periods"][0]["evidence"][0]["outpoint"].as_str().unwrap()));
}

#[test]
fn r135_large_reports_keep_small_nonzero_omissions_visible() {
    let mut r = summarize(&snapshot()).unwrap();
    r["summary"]["expected"] = json!(100_000);
    r["summary"]["rate_percent"] = json!(0.001);
    let page = render(&r).unwrap();
    assert!(page.contains("&lt;0.01%") && page.contains("width:0.001%"));
    assert!(!page.contains("class=\"chain\""));
}

#[test]
fn r135_lead_time_respects_capacity_and_cutoff() {
    let mut s = snapshot();
    s["events"][1]["time_ms"] = json!(13_000_000);
    let r = summarize(&s).unwrap();
    let bands = r["summary"]["lead"].as_array().unwrap();
    assert_eq!(bands.len(), 4);
    assert_eq!(
        bands
            .iter()
            .map(|v| v["expected"].as_u64().unwrap())
            .sum::<u64>(),
        8
    );
    assert_eq!(
        bands
            .iter()
            .map(|v| v["missed"].as_u64().unwrap())
            .sum::<u64>(),
        1
    );
    assert_eq!(r["periods"][1]["lead"][0]["expected"], 3);
    assert!(r["periods"][2]["lead"].is_null());
    assert!(r["periods"][0]["sealed_ms"].is_number());
    assert!(render(&r).unwrap().contains("Bet lead time"));
    for (ms, i) in [
        (600_000, 0),
        (599_999, 1),
        (300_000, 1),
        (299_999, 2),
        (60_000, 2),
        (59_999, 3),
        (0, 3),
    ] {
        assert_eq!(crate::audit::band(ms), i);
    }
}
