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
mod rankings;
#[cfg(test)]
mod tests;

fn main() -> Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let check = args.len() == 2 && args[0] == "check-config";
    let plan = args.len() == 7 && args[0] == "plan";
    let cancel = args.len() == 5 && args[0] == "cancel-plan";
    ensure!(
        check || plan || cancel || (3..=4).contains(&args.len()) && matches!(args[0].as_str(), "once" | "serve"),
        "race-feed check-config PROFILE.json | once|serve PROFILE.json CACHE.sqlite [PORT] | plan PROFILE.json CACHE.sqlite POOL PERIOD OPENS_UNIX TARGET | cancel-plan PROFILE.json CACHE.sqlite POOL PERIOD"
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
    if plan || cancel {
        let pool = chain::check_id(&args[3])?;
        let period = args[4].parse::<u64>()?;
        ensure!(
            period > 0 && period.to_string() == args[4],
            "invalid period"
        );
        ensure!(
            cfg.deployment
                .as_ref()
                .context("deployment required")?
                .pools
                .iter()
                .any(|p| p == pool),
            "unwatched pool"
        );
        let event = if plan {
            cache::plan(&db, pool, &args[4], args[5].parse()?, args[6].parse()?)?
        } else {
            cache::cancel(&db, pool, &args[4])?;
            cache::event(&db, pool, &args[4])?
        };
        println!(
            "{}",
            json!({"event":event,"pool":pool,"period":period.to_string()})
        );
        return Ok(());
    }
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
        let previous = shared
            .read()
            .unwrap()
            .btc
            .as_ref()
            .and_then(|v| v["height"].as_u64())
            .and_then(|h| u32::try_from(h).ok());
        let result = bitcoin_feed::refresh_tip(&bitcoin, previous);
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
    // Backfill in isolation. Neither entering a race nor refreshing the tip
    // should wait for historical requests, even on a slow Esplora endpoint.
    let shared = state.clone();
    let bitcoin = cfg.clone();
    thread::spawn(move || {
        let mut cache: Arc<[Value]> = Arc::default();
        loop {
            // Notice a new tip promptly without increasing the request rate
            // while the published window is complete.
            let head = shared.read().unwrap().btc.clone();
            if head.is_none()
                || (cache.len() == bitcoin_feed::WINDOW
                    && head.as_ref().is_some_and(|b| b["hash"] == cache[0]["hash"]))
            {
                thread::sleep(Duration::from_secs(1));
                continue;
            }
            if let Some(block) = head {
                if cache.first().is_none_or(|v| v["hash"] != block["hash"])
                    || (cache.len() < bitcoin_feed::WINDOW
                        && cache.last().is_some_and(|v| v["height"] != 0))
                {
                    match bitcoin_feed::recent(&bitcoin, &block, &cache) {
                        Ok(chain) => {
                            cache = chain.into();
                            shared.write().unwrap().recent = cache.clone();
                        }
                        Err(e) => eprintln!("Bitcoin history: {e}"),
                    }
                }
            }
            thread::sleep(Duration::from_secs(15));
        }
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
