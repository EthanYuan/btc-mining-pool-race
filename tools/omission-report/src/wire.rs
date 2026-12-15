//! Strict readers for the public v4 Race Molecule layout. No contract build required.
use crate::Result;
use serde_json::Value;
pub const ABS: u64 = 0x4000_0000_0000_0000;

pub fn hex0(bytes: &[u8]) -> String {
    format!("0x{}", hex::encode(bytes))
}
pub fn hash(bytes: &[u8]) -> String {
    let mut out = [0; 32];
    let mut h = blake2b_ref::Blake2bBuilder::new(32)
        .personal(b"ckb-default-hash")
        .build();
    h.update(bytes);
    h.finalize(&mut out);
    hex0(&out)
}
pub fn text(v: &Value) -> Result<&str> {
    v.as_str().ok_or_else(|| "string required".into())
}
pub fn bytes(v: &Value) -> Result<Vec<u8>> {
    Ok(hex::decode(
        text(v)?.strip_prefix("0x").ok_or("hex required")?,
    )?)
}
pub fn id(v: &Value) -> Result<String> {
    let b = bytes(v)?;
    if b.len() != 32 {
        return Err("expected a 32-byte identifier".into());
    }
    Ok(hex0(&b))
}
pub fn num(v: &Value) -> Result<u64> {
    Ok(u64::from_str_radix(
        text(v)?.strip_prefix("0x").ok_or("hex integer required")?,
        16,
    )?)
}
pub fn array(v: &Value) -> Result<&Vec<Value>> {
    v.as_array().ok_or_else(|| "array required".into())
}
pub fn table(fields: &[Vec<u8>]) -> Vec<u8> {
    let mut start = 4 * (fields.len() + 1);
    let mut b = ((start + fields.iter().map(Vec::len).sum::<usize>()) as u32)
        .to_le_bytes()
        .to_vec();
    for p in fields {
        b.extend((start as u32).to_le_bytes());
        start += p.len()
    }
    for p in fields {
        b.extend(p)
    }
    b
}
pub fn script(v: &Value) -> Result<Vec<u8>> {
    let kind = match text(&v["hash_type"])? {
        "data" => 0,
        "type" => 1,
        "data1" => 2,
        "data2" => 4,
        _ => return Err("invalid hash_type".into()),
    };
    id(&v["code_hash"])?;
    let args = bytes(&v["args"])?;
    let mut encoded = (args.len() as u32).to_le_bytes().to_vec();
    encoded.extend(args);
    Ok(table(&[bytes(&v["code_hash"])?, vec![kind], encoded]))
}
fn u32n(b: &[u8]) -> Result<usize> {
    Ok(u32::from_le_bytes(b.try_into()?) as usize)
}
fn int(b: &[u8]) -> Result<u64> {
    Ok(u64::from_le_bytes(b.try_into()?))
}
fn byte(b: &[u8]) -> Result<u8> {
    match b {
        [v] => Ok(*v),
        _ => Err("expected a byte".into()),
    }
}
fn abs(b: &[u8]) -> Result<u64> {
    let n = int(b)?;
    if n >> 56 != 0x40 {
        return Err("invalid absolute timestamp".into());
    }
    Ok(n - ABS)
}
fn unpack(b: &[u8], n: Option<usize>) -> Result<Vec<&[u8]>> {
    let bad = || "invalid Molecule table";
    if b.len() < 4 || u32n(&b[..4])? != b.len() {
        return Err(bad().into());
    }
    if b.len() == 4 && n.is_none() {
        return Ok(vec![]);
    }
    let first = u32n(b.get(4..8).ok_or_else(bad)?)?;
    if first < 8 || first > b.len() || first % 4 != 0 || n.is_some_and(|x| x != first / 4 - 1) {
        return Err(bad().into());
    }
    let mut offsets = b[4..first]
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| u32n(b))
        .collect::<Result<Vec<_>>>()?;
    offsets.push(b.len());
    offsets
        .windows(2)
        .map(|x| b.get(x[0]..x[1]).ok_or_else(|| bad().into()))
        .collect()
}
fn check_lock(b: &[u8]) -> Result<()> {
    let f = unpack(b, Some(3))?;
    if f[0].len() != 32
        || !matches!(byte(f[1])?, 0 | 1 | 2 | 4)
        || f[2].len() < 4
        || u32n(&f[2][..4])? != f[2].len() - 4
    {
        return Err("invalid lock".into());
    }
    Ok(())
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub born: u64,
    pub stake: u64,
    pub choice: u8,
    pub payout: String,
}
#[derive(Clone, Debug)]
pub struct Bet {
    pub point: String,
    pub period: u64,
    pub entry: Entry,
    pub ms: u64,
    pub refund: u64,
}
#[derive(Clone, Debug)]
pub struct Round {
    pub config: String,
    pub operator: String,
    pub period: u64,
    pub phase: u8,
    pub cap: usize,
    pub choices: u8,
    pub min: u64,
    pub close_ms: u64,
    pub seal: u64,
    pub result_ms: u64,
    pub entries: Vec<Entry>,
    pub target: u32,
}
pub fn round(data: &[u8]) -> Result<Round> {
    let f = unpack(data, Some(7))?;
    let c = unpack(f[4], Some(16))?;
    if byte(c[0])? != 4 {
        return Err("unsupported Race version, expected 4".into());
    }
    check_lock(c[15])?;
    let mut entries = Vec::new();
    for b in unpack(f[5], None)? {
        let e = unpack(b, Some(2))?;
        check_lock(e[1])?;
        if e[0].len() != 17 {
            return Err("bad roster entry".into());
        }
        entries.push(Entry {
            born: int(&e[0][9..])?,
            stake: int(&e[0][1..9])?,
            choice: e[0][0],
            payout: hash(e[1]),
        });
    }
    let cap = u16::from_le_bytes(c[8].try_into()?) as usize;
    if !(1..=2000).contains(&cap) || entries.len() > cap || byte(f[0])? > 3 || int(f[1])? == 0 {
        return Err("invalid v4 round".into());
    }
    Ok(Round {
        config: hash(f[4]),
        operator: hash(c[15]),
        period: int(f[1])?,
        phase: byte(f[0])?,
        cap,
        choices: byte(c[6])?,
        min: int(c[7])?,
        close_ms: int(c[9])?.checked_mul(1000).ok_or("time overflow")?,
        seal: abs(c[10])?,
        result_ms: abs(c[11])?.checked_mul(1000).ok_or("time overflow")?,
        entries,
        target: u32::from_le_bytes(c[2].try_into()?),
    })
}
pub fn bet(data: &[u8], point: String, height: u64, ms: u64, stake: u64) -> Result<Bet> {
    let f = unpack(data, Some(2))?;
    let t = f[0];
    check_lock(f[1])?;
    if t.len() != 17 || unpack(f[1], Some(3))?[2].len() > 68 || stake < 30_000_000_000 {
        return Err("invalid v4 Bet".into());
    }
    Ok(Bet {
        point,
        period: int(&t[..8])?,
        entry: Entry {
            born: height,
            stake,
            choice: t[8],
            payout: hash(f[1]),
        },
        ms,
        refund: abs(&t[9..17])?,
    })
}
