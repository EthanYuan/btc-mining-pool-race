//! Local, read-only JSON API. Each request reads one SQLite snapshot.
use super::{ensure, json, Result, Value};
use crate::{
    bitcoin_feed,
    cache::{self, Anchor, Scope},
    chain::{check_id, Network},
};
use anyhow::{bail, Context};
use rusqlite::Connection;
use std::{
    collections::BTreeMap,
    sync::{Arc, RwLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tiny_http::{Header, Method, Response, Server};

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
#[derive(Clone, Default)]
pub struct Health {
    pub anchor: Option<Anchor>,
    pub checked: u64,
    pub failed: bool,
    pub btc: Option<Value>,
    pub recent: Arc<[Value]>,
    pub btc_checked: u64,
    pub btc_failed: bool,
}
impl Health {
    pub fn synced(a: Anchor) -> Self {
        Self {
            anchor: Some(a),
            checked: now(),
            ..Self::default()
        }
    }
    pub fn fail(&mut self) {
        self.failed = true;
    }
    fn stale(&self) -> bool {
        self.failed || now().saturating_sub(self.checked) > 90
    }
    fn bitcoin(&self, limit: usize) -> Value {
        let status = if self.btc.is_none() {
            "unavailable"
        } else if self.btc_failed || now().saturating_sub(self.btc_checked) > 180 {
            "stale"
        } else {
            "ready"
        };
        let recent = match (&self.btc, self.recent.first()) {
            (Some(block), Some(first)) if status == "ready" && block["hash"] == first["hash"] => {
                &self.recent[..limit.min(self.recent.len())]
            }
            _ => &[],
        };
        let mut view = json!({"status":status,"checkedAt":self.btc_checked,"block":self.btc});
        if !recent.is_empty() {
            view["recent"] = json!(recent);
        }
        view
    }
}
type Params<'a> = BTreeMap<&'a str, &'a str>;
fn params(q: &str) -> Result<Params<'_>> {
    let mut out = Params::new();
    if !q.is_empty() {
        for pair in q.split('&') {
            let (k, v) = pair.split_once('=').context("expected key=value")?;
            ensure!(
                !v.is_empty() && out.insert(k, v).is_none(),
                "empty or duplicate parameter"
            );
        }
    }
    Ok(out)
}
fn period<'a>(q: &mut Params<'a>) -> Result<(&'a str, &'a str)> {
    let p = check_id(q.remove("pool").context("expected pool")?)?;
    let n = q.remove("period").context("expected period")?;
    let number = n.parse::<u64>()?;
    ensure!(number > 0 && n == number.to_string(), "invalid period");
    Ok((p, n))
}
fn query(db: &Connection, cfg: &Network, s: &Health, path: &str, raw: &str) -> Result<Value> {
    let mut q = params(raw)?;
    let mut item = if path == "/v1/trends" {
        ensure!(q.is_empty(), "unexpected query");
        json!({"network":cfg.network,"genesis":cfg.ckb_genesis,"bitcoin":s.bitcoin(bitcoin_feed::WINDOW)})
    } else if path == "/v1/rankings" {
        let days = match q.remove("days") {
            None => 0,
            Some("1") => 1,
            Some("7") => 7,
            Some("30") => 30,
            _ => bail!("invalid range"),
        };
        ensure!(q.is_empty(), "unexpected query");
        let mut v = crate::rankings::standings(db, cfg.confirmations, days)?;
        v["genesis"] = json!(cfg.ckb_genesis);
        v["network"] = json!(cfg.network);
        v
    } else if path == "/v1/target" || path == "/v1/round" {
        let (pool, n) = period(&mut q)?;
        ensure!(q.is_empty(), "unexpected query");
        let at = cache::latest(db)?.context("not synchronized")?;
        let mut v = cache::round_at(db, pool, n, at.height)?.context("unknown period")?;
        if path == "/v1/round" {
            v["event"] = json!(cache::event(db, pool, n)?);
            json!({"at":at,"round":v})
        } else {
            let height = u32::try_from(v["height"].as_u64().context("invalid target")?)?;
            let bitcoin = s.bitcoin(0);
            ensure!(
                bitcoin["status"] == "ready" && !s.stale(),
                "target unavailable"
            );
            let tip = &bitcoin["block"];
            let head = tip["height"].as_u64().context("no Bitcoin tip")?;
            if head < u64::from(height) {
                json!({"at":at,"target":null,"height":height,"depth":0})
            } else {
                let block = if head == u64::from(height) {
                    tip.clone()
                } else {
                    bitcoin_feed::observe(cfg, Some(height)).context("target unavailable")?
                };
                json!({"at":at,"target":bitcoin_feed::judge(&v,&block)?,"height":height,"depth":head-u64::from(height)})
            }
        }
    } else {
        let limit = q.remove("limit").unwrap_or("20").parse::<usize>()?;
        ensure!((1..=100).contains(&limit), "invalid limit");
        let cursor = q.remove("cursor");
        if path == "/v1/bets" {
            let scope = if let Some(lock) = q.remove("lockHash") {
                Scope::Player(check_id(lock)?)
            } else {
                let (p, n) = period(&mut q)?;
                Scope::Period(p, n)
            };
            ensure!(q.is_empty(), "unexpected query");
            cache::bets(db, scope, cursor, limit)?
        } else {
            ensure!(q.is_empty(), "unexpected query");
            if path == "/v1/rounds" {
                cache::rounds(db, cursor, limit, cfg.confirmations)?
            } else {
                ensure!(cursor.is_none(), "use /v1/rounds for older pages");
                let rounds = if cfg.deployment.is_some() {
                    cache::rounds(db, None, limit, cfg.confirmations)?
                } else {
                    Value::Null
                };
                let lobby = match &cfg.deployment {
                    Some(d) => cache::lobby(db, &d.pools, cfg.confirmations)?,
                    None => Value::Null,
                };
                json!({"ckb":cache::latest(db)?,"bitcoin":s.bitcoin(12),"rounds":rounds,"lobby":lobby,"plans":cache::plans(db)?,"account":null,
                    "network":cfg.network,"confirmations":cfg.confirmations,"genesis":cfg.ckb_genesis,"bitcoinGenesis":cfg.bitcoin_genesis,
                    "deployment":cfg.deployment,"now":now()})
            }
        }
    };
    item["readOnly"] = json!(true);
    item["checkedAt"] = json!(s.checked);
    item["status"] = json!(if s.stale() {
        "stale"
    } else if cfg.deployment.is_none() {
        "unconfigured"
    } else {
        "ready"
    });
    Ok(item)
}
fn error(status: &str) -> Value {
    json!({"status":status,"readOnly":true})
}
pub fn route(db: &Connection, cfg: &Network, s: &Health, url: &str) -> (u16, Value) {
    let (path, q) = url.split_once('?').unwrap_or((url, ""));
    if !matches!(
        path,
        "/v1/trends"
            | "/v1/rankings"
            | "/v1/bets"
            | "/v1/rounds"
            | "/v1/snapshot"
            | "/v1/target"
            | "/v1/round"
    ) {
        return (404, error("not_found"));
    }
    if path != "/v1/snapshot" && cfg.deployment.is_none() {
        return (503, error("unconfigured"));
    }
    let Some(ref current) = s.anchor else {
        return (503, error(if s.failed { "unavailable" } else { "syncing" }));
    };
    if !matches!(cache::latest(db),Ok(Some(ref a)) if a==current) {
        return (503, error("syncing"));
    }
    match query(db, cfg, s, path, q) {
        Ok(v) => (200, v),
        Err(e) => match e.to_string().as_str() {
            "cursor expired" => (409, error("cursor_expired")),
            "unknown period" => (404, error("not_found")),
            "target unavailable" => (503, error("unavailable")),
            _ if e.downcast_ref::<rusqlite::Error>().is_some() => (503, error("unavailable")),
            _ => (400, error("bad_request")),
        },
    }
}
fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k, v).expect("static or validated header")
}
fn local(host: &str) -> bool {
    let split = host.split_once(':');
    let (h, p) = split.unwrap_or((host, "80"));
    matches!(h, "localhost" | "127.0.0.1") && p.parse::<u16>().is_ok()
}
fn origin(s: &str) -> bool {
    s.strip_prefix("http://")
        .or_else(|| s.strip_prefix("https://"))
        .is_some_and(local)
}
pub fn serve(server: Server, file: &str, cfg: &Network, health: Arc<RwLock<Health>>) -> Result<()> {
    let server = Arc::new(server);
    // A historical Bitcoin lookup must not block independent player requests.
    for _ in 0..3 {
        let server = server.clone();
        let file = file.to_owned();
        let cfg = cfg.clone();
        let health = health.clone();
        std::thread::spawn(move || {
            if let Err(e) = worker(&server, &file, &cfg, &health) {
                eprintln!("HTTP reader stopped: {e}");
            }
        });
    }
    worker(&server, file, cfg, &health)
}
fn worker(server: &Server, file: &str, cfg: &Network, health: &RwLock<Health>) -> Result<()> {
    let db = Connection::open_with_flags(file, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("PRAGMA query_only=ON;")?;
    for req in server.incoming_requests() {
        let host = req
            .headers()
            .iter()
            .find(|h| h.field.equiv("Host"))
            .map(|h| h.value.as_str());
        let caller = req
            .headers()
            .iter()
            .find(|h| h.field.equiv("Origin"))
            .map(|h| h.value.as_str());
        let (code, body) = if !host.is_some_and(local) || caller.is_some_and(|s| !origin(s)) {
            (403, error("forbidden"))
        } else if req.method() != &Method::Get {
            (405, error("method_not_allowed"))
        } else if req.url().len() > 2048 {
            (400, error("bad_request"))
        } else {
            let snap = health
                .read()
                .map_err(|_| anyhow::anyhow!("worker stopped"))?
                .clone();
            let tx = db.unchecked_transaction()?;
            route(&tx, cfg, &snap, req.url())
        };
        let mut r = Response::from_data(serde_json::to_vec(&body)?)
            .with_status_code(code)
            .with_header(header("Content-Type", "application/json; charset=utf-8"))
            .with_header(header("Cache-Control", "no-store"))
            .with_header(header("Vary", "Origin"));
        if let Some(o) = caller.filter(|s| origin(s)) {
            r = r.with_header(header("Access-Control-Allow-Origin", o));
        }
        let _ = req.respond(r);
    }
    bail!("HTTP listener stopped")
}
