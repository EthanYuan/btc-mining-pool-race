mod audit;
mod report;
mod rpc;
mod sample;
#[cfg(test)]
mod tests;
mod wire;
use serde_json::Value;
use std::{env, fs, path::Path};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn load(p: &str) -> Result<Value> {
    Ok(serde_json::from_slice(&fs::read(p)?)?)
}
fn publish(data: &Value, dir: &Path) -> Result<()> {
    let report = audit::summarize(data)?;
    let html = report::render(&report)?;
    if dir.exists() {
        return Err("choose a new directory for each snapshot".into());
    }
    fs::create_dir_all(dir)?;
    fs::write(dir.join("evidence.json"), serde_json::to_vec_pretty(data)?)?;
    fs::write(dir.join("report.json"), serde_json::to_vec_pretty(&report)?)?;
    fs::write(dir.join("index.html"), html)?;
    println!(
        "{}\n{}",
        dir.join("index.html").display(),
        report["summary"]
    );
    Ok(())
}
fn run() -> Result<()> {
    let a = env::args().skip(1).collect::<Vec<_>>();
    match a.as_slice() {
        [op, out] if op == "example" => publish(&sample::snapshot(), Path::new(out)),
        [op, input, out] if op == "replay" => publish(&load(input)?, Path::new(out)),
        [op, input, out] if op == "live" => publish(&rpc::snapshot(&load(input)?)?, Path::new(out)),
        _ => Err(
            "race-omissions example OUT | replay EVIDENCE.json OUT | live DEPLOYMENT.json OUT"
                .into(),
        ),
    }
}
fn main() {
    if let Err(e) = run() {
        eprintln!("race-omissions: {e}");
        std::process::exit(1);
    }
}
