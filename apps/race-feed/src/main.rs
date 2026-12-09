use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{
    sync::{Arc, RwLock},
    thread,
    time::Duration,
};
mod api;
mod bitcoin_feed;
mod cache;
mod chain;
#[cfg(test)]
mod chain_tests;
mod config;
mod decode;
mod model;
#[cfg(test)]
mod tests;

fn main() -> Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let check = args.len() == 2 && args[0] == "check-config";
    ensure!(
        check || (3..=4).contains(&args.len()) && matches!(args[0].as_str(), "once" | "serve"),
        "race-feed check-config PROFILE.json | once|serve PROFILE.json CACHE.sqlite [PORT]"
    );
    let cfg = config::load(args[1].as_ref())?;
    let fingerprint = cfg.fingerprint()?;
    if check {
        println!(
            "{}",
            json!({
                "network":cfg.network,"ckbGenesis":cfg.ckb_genesis,"bitcoinGenesis":cfg.bitcoin_genesis,
                "deploymentConfigured":cfg.deployment.is_some(),"readOnly":true,"fingerprint":fingerprint,
            })
        );
        return Ok(());
    }
    let mut db = cache::open(&args[2])?;
    cache::bind(&db, &fingerprint)?;
    if args[0] == "once" {
        let mut s = api::Health::synced(
            chain::sync(&mut db, &chain::Node(&cfg.ckb_rpc), &cfg).context("CKB checkpoint")?,
        );
        s.btc = Some(bitcoin_feed::observe(&cfg, None).context("Bitcoin observation")?);
        s.btc_checked = api::now();
        let (code, data) = api::route(&db, &cfg, &s, "/v1/snapshot");
        ensure!(code == 200, "could not read current snapshot");
        println!("{}", serde_json::to_string(&data)?);
        return Ok(());
    }
    let port = args
        .get(3)
        .map_or(Ok(8787), |s| s.parse::<u16>())
        .context("invalid port")?;
    let server =
        tiny_http::Server::http(("127.0.0.1", port)).map_err(|e| anyhow::anyhow!("{e}"))?;
    eprintln!("Serving http://{}/v1/snapshot", server.server_addr());
    let state = Arc::new(RwLock::new(api::Health {
        anchor: cache::latest(&db)?,
        failed: true,
        ..Default::default()
    }));
    let shared = state.clone();
    let bitcoin = cfg.clone();
    thread::spawn(move || loop {
        let result = bitcoin_feed::observe(&bitcoin, None);
        {
            let mut s = shared.write().unwrap();
            match result {
                Ok(b) => {
                    s.btc = Some(b);
                    s.btc_checked = api::now();
                    s.btc_failed = false;
                }
                Err(e) => {
                    s.btc_failed = true;
                    eprintln!("Bitcoin refresh: {e}");
                }
            }
        }
        thread::sleep(Duration::from_secs(60));
    });
    let shared = state.clone();
    let ckb = cfg.clone();
    thread::spawn(move || loop {
        let result = chain::sync(&mut db, &chain::Node(&ckb.ckb_rpc), &ckb);
        {
            let mut s = shared.write().unwrap();
            match result {
                Ok(a) => {
                    s.anchor = Some(a);
                    s.checked = api::now();
                    s.failed = false;
                }
                Err(e) => {
                    s.fail();
                    eprintln!("CKB refresh: {e}");
                }
            }
        }
        thread::sleep(Duration::from_secs(20));
    });
    api::serve(server, &args[2], &cfg, state)
}
