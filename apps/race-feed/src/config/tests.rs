use super::*;
use crate::cache;
use serde_json::{json, Value};

fn hash(byte: &str) -> String {
    format!("0x{}", byte.repeat(32))
}

fn inputs() -> (Value, Value) {
    let mut profile: Value =
        serde_json::from_str(include_str!("../../../../config/feed.example.json")).unwrap();
    let mut manifest: Value =
        serde_json::from_str(include_str!("../../../../deployments/testnet.json")).unwrap();
    profile["watch"] = json!({"pools":[hash("01")],"fromBlock":100});
    manifest["deployment"] = json!({
        "codeHash":hash("02"),"hashType":"data2","spvTypeHash":hash("03"),
        "cellDep":{"outPoint":{"txHash":hash("04"),"index":0},"depType":"code"},
        "feeCeilingShannons":"1000000"
    });
    (profile, manifest)
}

fn resolve(profile: &Value, manifest: &Value) -> Result<Network> {
    let p: Profile = serde_json::from_value(profile.clone())?;
    let n = p.resolve(serde_json::from_value(manifest.clone())?)?;
    n.fingerprint()?;
    Ok(n)
}

#[test]
fn section_6_1_manifest_supplies_only_public_identity_and_operator_selects_pools() -> Result<()> {
    let (p, m) = inputs();
    let n = resolve(&p, &m)?;
    let dep = n.deployment.as_ref().unwrap();
    assert_eq!(dep.pools, [hash("01")]);
    assert_eq!(dep.from_block, 100);
    assert_eq!(dep.code_hash, hash("02"));
    assert_eq!(dep.spv_type_hash, hash("03"));
    assert_eq!(n.ckb_rpc, p["ckbRpc"]);
    assert_eq!(n.bitcoin_genesis, m["bitcoinGenesis"]);
    Ok(())
}

#[test]
fn section_6_1_reject_unknown_versions_mixed_profiles_and_incomplete_bindings() {
    let (p, m) = inputs();
    for (path, v) in [
        ("/network", json!("Mainnet")),
        ("/schemaVersion", json!(2)),
        ("/protocolVersion", json!(3)),
        ("/compatibleFeedVersions", json!(["9.9.9"])),
        ("/deployment", Value::Null),
        ("/deployment/codeHash", json!("0x00")),
        ("/deployment/hashType", json!("unknown")),
        ("/deployment/spvTypeHash", json!("")),
        ("/deployment/cellDep/outPoint/txHash", json!("broken")),
        ("/deployment/cellDep/outPoint/index", json!(-1)),
        ("/deployment/cellDep/depType", json!("other")),
        ("/deployment/feeCeilingShannons", json!("1.5")),
        (
            "/deployment/feeCeilingShannons",
            json!("18446744073709551616"),
        ),
    ] {
        let mut changed = m.clone();
        *changed.pointer_mut(path).unwrap() = v;
        assert!(resolve(&p, &changed).is_err(), "accepted {path}");
    }
    for (key, value) in [
        ("watch", Value::Null),
        ("watch", json!({"pools":[],"fromBlock":1})),
        (
            "watch",
            json!({"pools":[hash("01"),hash("01")],"fromBlock":1}),
        ),
        ("codeHash", json!(hash("02"))),
        ("privateKey", json!("unexpected")),
    ] {
        let mut changed = p.clone();
        changed[key] = value;
        assert!(resolve(&changed, &m).is_err(), "accepted {key}");
    }
    let mut public = m;
    public["ckbRpc"] = p["ckbRpc"].clone();
    assert!(resolve(&p, &public).is_err());
}

#[test]
fn r98_spv_rotation_and_network_changes_cannot_reuse_an_index() -> Result<()> {
    let (mut p, mut m) = inputs();
    let db = cache::open(":memory:")?;
    cache::bind(&db, &resolve(&p, &m)?.fingerprint()?)?;
    p["ckbRpc"] = json!("https://alternate.example.org");
    cache::bind(&db, &resolve(&p, &m)?.fingerprint()?)?;
    m["deployment"]["spvTypeHash"] = json!(hash("05"));
    assert!(cache::bind(&db, &resolve(&p, &m)?.fingerprint()?).is_err());
    m["deployment"]["spvTypeHash"] = json!(hash("03"));
    m["bitcoinGenesis"] = json!("ab".repeat(32));
    assert!(cache::bind(&db, &resolve(&p, &m)?.fingerprint()?).is_err());
    Ok(())
}

#[test]
fn section_6_1_only_an_explicit_null_allows_a_chain_only_manifest() {
    let (mut profile, mut manifest) = inputs();
    profile["watch"] = Value::Null;
    manifest.as_object_mut().unwrap().remove("deployment");
    assert!(resolve(&profile, &manifest).is_err());
    manifest["deployment"] = Value::Null;
    assert!(resolve(&profile, &manifest).unwrap().deployment.is_none());
    profile["confirmations"] = json!(0);
    assert!(resolve(&profile, &manifest).is_err());
}

#[test]
fn section_6_1_operator_policy_shares_the_profile_but_cannot_start_a_feed() {
    let operator: Value =
        serde_json::from_str(include_str!("../../../../config/operator.example.json")).unwrap();
    let (profile, _) = inputs();
    for key in ["manifest", "network", "confirmations"] {
        assert_eq!(operator[key], profile[key]);
    }
    assert!(serde_json::from_value::<Profile>(operator).is_err());
}

#[test]
fn r94_esplora_fallbacks_preserve_the_index_and_retry_whole_observations() -> Result<()> {
    let (mut p, m) = inputs();
    let old = resolve(&p, &m)?.fingerprint()?;
    p["bitcoinFallbacks"] = json!(["https://other.example/api"]);
    let cfg = resolve(&p, &m)?;
    assert_eq!(old, cfg.fingerprint()?);
    let mut seen = vec![];
    let result = crate::bitcoin_feed::with_provider(&cfg, |endpoint| {
        seen.push(endpoint.to_owned());
        if endpoint == cfg.bitcoin_api {
            anyhow::bail!("throttled")
        }
        Ok(17)
    })?;
    assert_eq!(result, 17);
    assert_eq!(
        seen,
        [
            cfg.bitcoin_api.clone(),
            "https://other.example/api".to_owned()
        ]
    );
    assert!(crate::bitcoin_feed::with_provider::<()>(&cfg, |_| anyhow::bail!("missing")).is_err());
    Ok(())
}
