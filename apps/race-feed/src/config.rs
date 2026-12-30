//! Join an operator's feed settings to a public deployment record.
//! The HTTP API and the index continue to use the original Network projection.
use crate::chain::{check_id, Deployment, Network};
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

#[cfg(test)]
mod tests;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Profile {
    network: String,
    manifest: PathBuf,
    ckb_rpc: String,
    bitcoin_api: String,
    #[serde(default)]
    bitcoin_fallbacks: Vec<String>,
    confirmations: u64,
    watch: Option<Watch>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Watch {
    pools: Vec<String>,
    from_block: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema_version: u32,
    protocol_version: u32,
    compatible_feed_versions: Vec<String>,
    network: String,
    ckb_genesis: String,
    bitcoin_genesis: String,
    // Require an explicit null in a chain-only manifest.
    #[serde(deserialize_with = "Option::deserialize")]
    deployment: Option<Contract>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Contract {
    code_hash: String,
    hash_type: String,
    spv_type_hash: String,
    cell_dep: CellDep,
    fee_ceiling_shannons: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CellDep {
    out_point: OutPoint,
    dep_type: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OutPoint {
    tx_hash: String,
    #[serde(rename = "index")]
    _index: u32,
}

impl Profile {
    fn resolve(self, m: Manifest) -> Result<Network> {
        ensure!(m.schema_version == 1, "unsupported manifest schema");
        ensure!(m.protocol_version == 4, "expected Race v4");
        ensure!(
            m.compatible_feed_versions
                .iter()
                .any(|v| v == env!("CARGO_PKG_VERSION")),
            "incompatible race-feed version"
        );
        ensure!(
            self.network == m.network,
            "profile and manifest name different networks"
        );
        let deployment = match (m.deployment, self.watch) {
            (None, None) => None,
            (Some(c), Some(w)) => {
                check_id(&c.cell_dep.out_point.tx_hash)?;
                ensure!(
                    matches!(c.cell_dep.dep_type.as_str(), "code" | "depGroup"),
                    "invalid CellDep type"
                );
                let ceiling = c
                    .fee_ceiling_shannons
                    .parse::<u64>()
                    .context("invalid fee ceiling")?;
                ensure!(
                    ceiling.to_string() == c.fee_ceiling_shannons,
                    "expected decimal shannons"
                );
                Some(Deployment {
                    code_hash: c.code_hash,
                    hash_type: c.hash_type,
                    spv_type_hash: c.spv_type_hash,
                    pools: w.pools,
                    from_block: w.from_block,
                })
            }
            (None, Some(_)) => anyhow::bail!("cannot watch pools without a deployment"),
            (Some(_), None) => {
                anyhow::bail!("a deployment requires watch.pools and watch.fromBlock")
            }
        };
        Ok(Network {
            ckb_rpc: self.ckb_rpc,
            bitcoin_api: self.bitcoin_api,
            bitcoin_fallbacks: self.bitcoin_fallbacks,
            network: m.network,
            ckb_genesis: m.ckb_genesis,
            bitcoin_genesis: m.bitcoin_genesis,
            confirmations: self.confirmations,
            deployment,
        })
    }
}

pub fn load(path: &Path) -> Result<Network> {
    let raw = fs::read(path).context("read feed profile")?;
    // Select the format before deserializing so unknown and duplicate fields
    // fail in the selected format and malformed profiles cannot fall back.
    let shape: serde_json::Value = serde_json::from_slice(&raw)?;
    let cfg: Network = if shape.get("manifest").is_some() {
        let profile: Profile = serde_json::from_slice(&raw).context("invalid feed profile")?;
        let manifest = path
            .parent()
            .context("missing profile directory")?
            .join(&profile.manifest);
        let public =
            fs::read(&manifest).with_context(|| format!("read manifest {}", manifest.display()))?;
        profile.resolve(serde_json::from_slice(&public).context("invalid deployment manifest")?)?
    } else {
        serde_json::from_slice(&raw).context("invalid inline network configuration")?
    };
    for endpoint in [&cfg.ckb_rpc, &cfg.bitcoin_api]
        .into_iter()
        .chain(&cfg.bitcoin_fallbacks)
    {
        let authority = endpoint
            .strip_prefix("https://")
            .or_else(|| endpoint.strip_prefix("http://"))
            .and_then(|s| s.split(['/', '?', '#']).next())
            .unwrap_or_default();
        ensure!(
            !authority.is_empty() && !endpoint.contains(char::is_whitespace),
            "expected an HTTP(S) endpoint"
        );
    }
    Ok(cfg)
}
