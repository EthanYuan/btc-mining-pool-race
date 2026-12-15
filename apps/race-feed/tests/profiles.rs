//! Run the published configuration commands outside the repository root.
use serde_json::Value;
use std::{path::Path, process::Command};

fn check(file: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(file);
    let output = Command::new(env!("CARGO_BIN_EXE_race-feed"))
        .arg("check-config")
        .arg(path)
        .output()
        .expect("run race-feed");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let summary = String::from_utf8(output.stdout).unwrap();
    assert!(!summary.contains("http") && !summary.contains("Rpc"));
    serde_json::from_str(&summary).unwrap()
}

#[test]
fn section_6_1_profiles_preserve_testnet_and_keep_distinct_indexes() {
    let testnet = check("config/feed.example.json");
    assert_eq!(testnet, check("apps/race-feed/testnet.json"));
    let mainnet = check("config/feed.mainnet.example.json");
    assert_eq!(testnet["network"], "Testnet4");
    assert_eq!(mainnet["network"], "Mainnet");
    for field in ["ckbGenesis", "bitcoinGenesis", "fingerprint"] {
        assert_ne!(mainnet[field], testnet[field]);
    }
    let three = check("config/feed.testnet3.example.json");
    assert_eq!(three["network"], "Testnet3");
    assert_eq!(three["ckbGenesis"], testnet["ckbGenesis"]);
    assert_eq!(
        three["bitcoinGenesis"],
        "000000000933ea01ad0ee984209779baaec3ced90fa3f408719526f8d77f4943"
    );
    assert_ne!(three["bitcoinGenesis"], testnet["bitcoinGenesis"]);
    assert_ne!(three["fingerprint"], testnet["fingerprint"]);
    for profile in [testnet, three, mainnet] {
        assert_eq!(profile["readOnly"], true);
        assert_eq!(profile["deploymentConfigured"], false);
    }
}
