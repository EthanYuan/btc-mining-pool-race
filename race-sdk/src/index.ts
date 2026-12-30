import { ccc, mol } from "@ckb-ccc/core";
import {
  buildPsbt,
  cellCommitment,
  commitmentScript as makeScript,
  checkCommitment as checkDigest,
  scanCommitments as scanDigests,
  type BitcoinBlocks,
  type Reference,
  type Parsed,
  parseBitcoin,
  fetchProofGroup,
  type Funding,
  type Output,
  type ProofService,
} from "@ckb-ccc/bitcoin";
export {
  readCoinbase,
  parseBitcoin, decodeClient,
  proofRpc,
  assertSignedPsbt,
} from "@ckb-ccc/bitcoin";
// A seal commits to the original Cell reference. Other seals may share its transaction.
export function commitmentScript(ref: Reference) {
  return makeScript(cellCommitment(ref));
}
export function checkCommitment(tx: Parsed, ref: Reference) {
  checkDigest(tx, cellCommitment(ref));
}
export function scanCommitments(source: BitcoinBlocks, first:number, last:number, ref: Reference) {
  return scanDigests(source, first, last, cellCommitment(ref));
}
export const ABS = 1n << 62n,
  REL = 3n << 62n,
  MASK = (1n << 56n) - 1n;
const MAX = (1n << 64n) - 1n;
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
const rule = mol.table({
  name: mol.Bytes,
  tags: mol.BytesVec,
  scripts: mol.BytesVec,
});
export const poolMap = mol.vector(rule);
export const configCodec = mol.table({
  version: mol.Uint8,
  spvTypeHash: mol.Byte32,
  targetHeight: mol.Uint32,
  leadBlocks: mol.Uint8,
  resultDepth: mol.Uint8,
  poolMapHash: mol.Byte32,
  poolCount: mol.Uint8,
  minStake: mol.Uint64,
  maxBets: mol.Uint16,
  betDeadline: mol.Uint64,
  sealDeadline: mol.Uint64,
  resultDeadline: mol.Uint64,
  refundWait: mol.Uint64,
  maxFee: mol.Uint64,
  rakeBps: mol.Uint16,
  operatorLock: ccc.Script,
});
const terms = mol.struct({
  period: mol.Uint64,
  choice: mol.Uint8,
  refundAfter: mol.Uint64,
});
export const betCodec = mol.table({ terms, payoutLock: ccc.Script });
const nums = mol.struct({
  choice: mol.Uint8,
  stake: mol.Uint64,
  born: mol.Uint64,
});
const entry = mol.table({ nums, payoutLock: ccc.Script });
const ref = mol.struct({ outPoint: ccc.OutPoint, blockHash: mol.Byte32 });
export const roundCodec = mol.table({
  phase: mol.Uint8,
  period: mol.Uint64,
  openedAt: mol.Uint64,
  carry: mol.Uint64,
  config: configCodec,
  bets: mol.vector(entry),
  sealRef: mol.option(ref),
});
export const settlementCodec = mol.table({
  poolMap,
  sealTx: mol.Bytes,
  sealProof: mol.Bytes,
  target: mol.table({ coinbase: mol.Bytes, proof: mol.Bytes }),
});
export type Deployment = {
  codeHash: ccc.Hex;
  hashType: ccc.HashType;
  cellDep: ccc.CellDepLike;
  spvTypeHash: ccc.Hex;
  feeCeilingShannons: string;
};
export type Config = ReturnType<typeof configCodec.decode>;
export type Round = ReturnType<typeof roundCodec.decode>;
export type MapRules = ReturnType<typeof poolMap.decode>;
export type Born = {
  cell: ccc.Cell;
  height: bigint;
  timestamp: bigint;
  blockHash: ccc.Hex;
};
export type OpeningChecks = {
  openingConfirmations: number;
  now: bigint;
  bitcoinHeight: number;
  probeInstance: ccc.Hex;
  operatorCodeHashes: ccc.Hex[];
  termsHash: ccc.Hex;
  map: MapRules;
  live: boolean;
  genesisVerified: boolean;
};
const encode = (tag: number, raw: Uint8Array) =>
  ccc.hexFrom(ccc.bytesConcat([tag], raw));
function timed(value: bigint, flag: bigint) {
  check((value & ~MASK) === flag, "invalid since");
  return value & MASK;
}
// Count the exact Molecule bytes checked by race-judge, excluding the witness tag.
export const MAX_POOL_MAP_BYTES = 4096;
export function checkedPoolMap(map: MapRules) {
  const raw = poolMap.encode(map);
  const excess = raw.length - MAX_POOL_MAP_BYTES;
  if (excess > 0)
    throw Error(
      `Pool map uses ${raw.length} of ${MAX_POOL_MAP_BYTES} bytes, over by ${excess} byte${excess === 1 ? "" : "s"}. Shorten optional names or tags before opening.`,
    );
  const scripts = map.flatMap((g) => g.scripts.map((script) => script.toLowerCase()));
  check(
    map.length >= 2 &&
      map.length <= 32 &&
      map.every((g) => g.scripts.length) &&
      new Set(scripts).size === scripts.length,
    "invalid map",
  );
  return raw;
}

function validMap(c: Config, map: MapRules) {
  const raw = checkedPoolMap(map);
  check(
    map.length === c.poolCount && ccc.hashCkb(raw) === c.poolMapHash,
    "invalid map",
  );
  return raw;
}
function validate(d: Deployment, c: Config) {
  const seal = timed(c.sealDeadline, ABS),
    result = timed(c.resultDeadline, ABS);
  check(
    c.version === 4 &&
      c.minStake >= 30000000000n &&
      c.maxBets >= 1 &&
      c.maxBets <= 2000 &&
      c.rakeBps <= 1000 &&
      c.maxFee <= BigInt(d.feeCeilingShannons) &&
      c.resultDepth >= 5 &&
      c.targetHeight + c.resultDepth <= 0xffffffff &&
      c.leadBlocks >= 6 &&
      seal >= c.betDeadline + 1200n &&
      result > seal &&
      result - seal <= 604800n &&
      timed(c.refundWait, REL) <= 86400n,
    "unsafe configuration",
  );
}
function checkedType(d: Deployment, cell: ccc.Cell) {
  const { type, lock } = cell.cellOutput;
  check(
    type &&
      type.codeHash === d.codeHash &&
      type.hashType === d.hashType &&
      type.args.length === 66 &&
      lock.codeHash === d.codeHash &&
      lock.hashType === d.hashType &&
      lock.args === type.hash(),
    "unexpected contract or proxy",
  );
  return type;
}
export function readRound(d: Deployment, cell: ccc.Cell) {
  checkedType(d, cell);
  check(cell.outputData.startsWith("0x01"), "expected Round");
  const a = roundCodec.decode(ccc.bytesFrom(cell.outputData).slice(1));
  validate(d, a.config);
  check(
    a.period > 0n && a.phase <= 3 && a.bets.length <= a.config.maxBets,
    "invalid round",
  );
  return a;
}
function transaction(d: Deployment, inputs: ccc.CellInputLike[] = []) {
  return ccc.Transaction.from({ cellDeps: [d.cellDep], inputs });
}
function addRound(
  tx: ccc.Transaction,
  type: ccc.Script,
  a: Round,
  capacity: bigint,
) {
  const lock = ccc.Script.from({ ...type, args: type.hash() });
  const data = encode(1, roundCodec.encode(a));
  const needed =
    BigInt(8 + 33 + 32 + 33 + 32 + ccc.bytesFrom(data).length) * 100000000n;
  check(
    capacity >= needed + a.carry && capacity <= MAX,
    "insufficient reserve",
  );
  tx.addOutput({ type, lock, capacity }, data);
  return needed;
}
function owner(c: Config, cell: ccc.Cell) {
  check(
    !cell.cellOutput.type && cell.cellOutput.lock.eq(c.operatorLock),
    "missing plain operator input",
  );
}
export function open(
  d: Deployment,
  c: Config,
  map: MapRules,
  fund: ccc.Cell,
  capacity: bigint,
  ready?: ccc.Cell,
) {
  validate(d, c);
  owner(c, fund);
  const prev = ready ? readRound(d, ready) : undefined;
  check(c.spvTypeHash === d.spvTypeHash, "retired SPV instance");
  const raw = validMap(c, map);
  if (prev) {
    check(
      prev.phase === 3 &&
        prev.config.operatorLock.eq(c.operatorLock) &&
        c.targetHeight > prev.config.targetHeight,
      "invalid renewal",
    );
    const kept = {
      ...prev.config,
      targetHeight: c.targetHeight,
      betDeadline: c.betDeadline,
      sealDeadline: c.sealDeadline,
      resultDeadline: c.resultDeadline,
    };
    check(
      !prev.carry ||
        ccc.hexFrom(configCodec.encode(kept)) ===
          ccc.hexFrom(configCodec.encode(c)),
      "changed prize terms",
    );
  }
  const id = ccc.hashCkb(
    ccc.bytesConcat(fund.outPoint.toBytes(), ccc.numToBytes(0, 8)),
  );
  const type = ready
    ? checkedType(d, ready)
    : ccc.Script.from({ codeHash: d.codeHash, hashType: d.hashType, args: id });
  const tx = transaction(d, ready ? [ready, fund] : [fund]);
  const a: Round = {
    phase: 0,
    period: (prev?.period ?? 0n) + 1n,
    openedAt: 0n,
    carry: prev?.carry ?? 0n,
    config: c,
    bets: [],
    sealRef: undefined,
  };
  const needed = addRound(tx, type, a, capacity);
  check(
    capacity >= needed + a.carry + 6800000000n + 3n * c.maxFee,
    "insufficient opening reserve",
  );
  tx.setWitnessArgs(0, {
    outputType: ccc.hexFrom(ccc.bytesConcat([0, 0, 0, 0], raw)),
  });
  return tx;
}
export function place(
  d: Deployment,
  round: ccc.Cell,
  checks: OpeningChecks,
  payoutLock: ccc.Script,
  choice: number,
  stake: bigint,
) {
  const a = readRound(d, round),
    c = a.config;
  validMap(c, checks.map);
  check(
    a.phase === 0 &&
      checks.live &&
      checks.genesisVerified &&
      checks.openingConfirmations >= 24 &&
      a.bets.length < c.maxBets &&
      checks.termsHash === ccc.hashCkb(configCodec.encode(c)),
    "stale opening",
  );
  check(
    checks.probeInstance === d.spvTypeHash &&
      d.spvTypeHash === c.spvTypeHash &&
      checks.operatorCodeHashes.includes(c.operatorLock.codeHash),
    "untrusted operator or SPV instance",
  );
  check(
    checks.now + 60n < c.betDeadline &&
      Number.isSafeInteger(checks.bitcoinHeight) &&
      checks.bitcoinHeight >= 0 &&
      checks.bitcoinHeight +
        Math.ceil(Number(timed(c.sealDeadline, ABS) - checks.now) / 600) +
        1 <=
        c.targetHeight - c.leadBlocks,
    "insufficient time",
  );
  check(
    Number.isInteger(choice) &&
      choice >= 0 &&
      choice < c.poolCount &&
      stake >= c.minStake &&
      stake <= MAX &&
      ccc.bytesFrom(payoutLock.args).length <= 64,
    "invalid stake or choice",
  );
  const tx = transaction(d);
  tx.addOutput(
    { ...round.cellOutput, capacity: stake },
    encode(
      2,
      betCodec.encode({
        terms: { choice, period: a.period, refundAfter: c.sealDeadline },
        payoutLock,
      }),
    ),
  );
  return tx;
}
function readBet(d: Deployment, cell: ccc.Cell) {
  checkedType(d, cell);
  check(cell.outputData.startsWith("0x02"), "expected Bet");
  return betCodec.decode(ccc.bytesFrom(cell.outputData).slice(1));
}
export function refundBet(d: Deployment, cell: ccc.Cell) {
  const b = readBet(d, cell);
  timed(b.terms.refundAfter, ABS);
  const tx = transaction(d, [{ ...cell, since: b.terms.refundAfter }]);
  tx.addOutput({ lock: b.payoutLock, capacity: cell.cellOutput.capacity });
  return tx;
}
export function collect(
  d: Deployment,
  current: Born,
  incoming: Born[],
  fund: ccc.Cell,
) {
  const { cell } = current,
    a = readRound(d, cell),
    c = a.config,
    type = checkedType(d, cell);
  owner(c, fund);
  check(
    a.phase === 0 && incoming.length && incoming.length <= c.maxBets,
    "invalid batch",
  );
  const openedAt = a.openedAt || current.height;
  let capacity = cell.cellOutput.capacity;
  const fresh = incoming.map((b) => {
    const { terms: t, payoutLock } = readBet(d, b.cell),
      stake = b.cell.cellOutput.capacity;
    check(
      checkedType(d, b.cell).eq(type) &&
        t.period === a.period &&
        t.choice < c.poolCount &&
        stake >= c.minStake &&
        timed(t.refundAfter, ABS) >= timed(c.sealDeadline, ABS) &&
        b.height > openedAt &&
        b.timestamp <= c.betDeadline * 1000n,
      "ineligible bet",
    );
    capacity += stake;
    return { nums: { choice: t.choice, stake, born: b.height }, payoutLock };
  });
  const rows = [...a.bets, ...fresh].sort((x, y) =>
      Number(x.nums.born - y.nums.born),
    ),
    out = rows.slice(c.maxBets);
  check(
    out.every((e) => !fresh.includes(e)),
    "incoming bet outside roster",
  );
  const tx = transaction(d, [cell, ...incoming.map((b) => b.cell), fund]);
  check(
    new Set(tx.inputs.map((i) => ccc.hexFrom(i.previousOutput.toBytes())))
      .size === tx.inputs.length,
    "duplicate input",
  );
  tx.headerDeps = [
    ...new Set([
      ...(a.openedAt ? [] : [current.blockHash]),
      ...incoming.map((x) => x.blockHash),
    ]),
  ];
  for (const row of out) capacity -= row.nums.stake;
  addRound(
    tx,
    type,
    { ...a, bets: rows.slice(0, c.maxBets), openedAt },
    capacity,
  );
  for (const row of out)
    tx.addOutput({ lock: row.payoutLock, capacity: row.nums.stake });
  return tx;
}
export function distribute(a: Round, winner?: number) {
  const bets = a.bets;
  check(bets.length > 0 && bets.length <= 2000, "empty or excessive roster");
  const pot = bets.reduce((v, b) => v + b.nums.stake, a.carry);
  check(pot <= MAX && a.config.rakeBps <= 1000, "pot or rate overflow");
  const chosen = bets.filter(
    (b) => winner === undefined || b.nums.choice === winner,
  );
  const winning = chosen.reduce((v, b) => v + b.nums.stake, 0n);
  const fee =
    winner === undefined || !winning
      ? 0n
      : (pot * BigInt(a.config.rakeBps)) / 10000n;
  const amount = winner === undefined ? pot - a.carry : pot - fee;
  const payouts = chosen.map((b) => ({
    lock: b.payoutLock,
    amount: (amount * b.nums.stake) / winning,
  }));
  let dust = amount - payouts.reduce((n, o) => n + o.amount, 0n);
  for (const p of payouts)
    if (dust > 0n) {
      p.amount++;
      dust--;
    }
  return {
    fee,
    payouts,
    carry: winner === undefined ? a.carry : winning ? 0n : pot,
  };
}
function finish(
  tx: ccc.Transaction,
  current: Born,
  a: Round,
  witness: ccc.Hex,
  winner?: number,
) {
  const { carry, payouts } = distribute(a, winner);
  let capacity = current.cell.cellOutput.capacity;
  for (const p of payouts) {
    tx.addOutput({ lock: p.lock, capacity: p.amount });
    capacity -= p.amount;
  }
  addRound(
    tx,
    current.cell.cellOutput.type!,
    { ...a, phase: 3, bets: [], openedAt: 0n, carry, sealRef: undefined },
    capacity,
  );
  tx.setWitnessArgs(0, { inputType: witness });
  check(tx.toBytes().length + 4 <= 512000, "transaction exceeds size limit");
  return tx;
}
export function advance(
  d: Deployment,
  current: Born,
  action: "seal" | "request" | "refund",
) {
  const { cell, blockHash } = current,
    a = readRound(d, cell),
    c = a.config;
  const before = { seal: 0, request: 1, refund: 2 }[action];
  check(a.phase === before && a.bets.length, "invalid round transition");
  const tx = transaction(d, [
    {
      ...cell,
      since: [c.sealDeadline, c.resultDeadline, c.refundWait][before]!,
    },
  ]);
  if (action === "refund") return finish(tx, current, a, "0x02000000");
  if (action === "request") {
    tx.headerDeps.push(blockHash);
    a.sealRef = { outPoint: cell.outPoint, blockHash };
  }
  addRound(
    tx,
    checkedType(d, cell),
    { ...a, phase: before + 1 },
    cell.cellOutput.capacity,
  );
  return tx;
}
export function close(
  d: Deployment,
  current: ccc.Cell,
  fund?: ccc.Cell,
  keep?: bigint,
) {
  const a = readRound(d, current);
  check(!a.bets.length && (a.phase === 3 || a.phase === 0), "active period");
  if (fund) owner(a.config, fund);
  check(fund || (a.carry && a.phase === 0), "operator required");
  const tx = transaction(d, [
    { ...current, since: a.phase === 0 ? a.config.resultDeadline : 0n },
    ...(fund ? [fund] : []),
  ]);
  if (a.carry) {
    const value = keep ?? current.cellOutput.capacity;
    check(
      a.phase === 3 || value >= current.cellOutput.capacity - a.config.maxFee,
      "excessive withdrawal",
    );
    addRound(tx, checkedType(d, current), { ...a, phase: 3 }, value);
  }
  return tx;
}
export function sealPsbt(
  d: Deployment,
  s: Born,
  confirmations: number,
  tip: number,
  inputs: Funding[],
  outputs: Output[],
  fee: bigint,
) {
  const a = readRound(d, s.cell);
  check(
    a.phase === 1 &&
      confirmations >= 24 &&
      tip < a.config.targetHeight - a.config.leadBlocks,
    "seal outside broadcast window",
  );
  return buildPsbt(
    cellCommitment({ outPoint: s.cell.outPoint, blockHash: s.blockHash }),
    undefined,
    inputs,
    outputs,
    fee,
  );
}
export function judge(map: MapRules, raw: ccc.Hex) {
  const t = parseBitcoin(raw);
  check(
    t.inputs.length === 1 &&
      t.inputs[0]!.vout === 0xffffffff &&
      t.inputs[0]!.txid === "0".repeat(64),
    "not coinbase",
  );
  const total = t.outputs.reduce((v, o) => v + o.amount, 0n);
  if (!total) return undefined;
  const i = map.findIndex(
    (rule) =>
      t.outputs.reduce(
        (v, o) => v + (rule.scripts.includes(o.script) ? o.amount : 0n),
        0n,
      ) *
        10n >=
      total * 9n,
  );
  return i < 0 ? undefined : i;
}
export type Located = { raw: ccc.Hex; height: number; index: number };
export async function settle(
  d: Deployment,
  s: Born,
  map: MapRules,
  seal: Located,
  coin: Located,
  client: Pick<ccc.Client, "getCellLiveNoCache">,
  service: ProofService,
) {
  const a = readRound(d, s.cell),
    c = a.config;
  validMap(c, map);
  check(
    (a.phase === 1 || a.phase === 2) &&
      coin.height === c.targetHeight &&
      coin.index === 0 &&
      seal.height + c.leadBlocks <= coin.height,
    "wrong seal or target height",
  );
  const reference = a.sealRef ?? {
    outPoint: s.cell.outPoint,
    blockHash: s.blockHash,
  };
  const commitment = parseBitcoin(seal.raw),
    target = parseBitcoin(coin.raw);
  checkCommitment(commitment, reference);
  const winner = judge(map, target.stripped);
  const group = await fetchProofGroup(client, service, c.spvTypeHash, [
    { txid: commitment.txid, height: seal.height, index: seal.index, depth: 0 },
    { txid: target.txid, height: coin.height, index: 0, depth: c.resultDepth },
  ]);
  const tx = transaction(d, [s.cell]);
  tx.addCellDeps(group.dep);
  if (a.phase === 1) tx.headerDeps.push(s.blockHash);
  const bytes = settlementCodec.encode({
    poolMap: map,
    sealTx: commitment.stripped,
    sealProof: group.proofs[0]!,
    target: { coinbase: target.stripped, proof: group.proofs[1]! },
  });
  return finish(
    tx,
    s,
    a,
    ccc.hexFrom(ccc.bytesConcat([1, 0, 0, 0], bytes)),
    winner,
  );
}
export * from "./operator.js";
export * from "./chain.js";

/** Recover the immutable map by following input zero to the open or renew transaction. */
export async function recoverOpening(
  d: Deployment,
  out: ccc.OutPoint,
  read: (
    p: ccc.OutPoint,
    live: boolean,
  ) => Promise<Born & { tx: ccc.Transaction }>,
) {
  const current = await read(out, true);
  const a = readRound(d, current.cell);
  check(a.phase !== 3, "period has ended");
  const type = checkedType(d, current.cell);
  const digest = ccc.hashCkb(configCodec.encode(a.config));
  let cursor = current,
    point = out;
  const seen = new Set<string>();
  for (;;) {
    const item = readRound(d, cursor.cell);
    check(
      cursor.cell.outPoint.eq(point) &&
        cursor.tx.hash() === point.txHash &&
        !seen.has(point.txHash) &&
        type.eq(checkedType(d, cursor.cell)) &&
        item.period === a.period &&
        item.carry === a.carry &&
        ccc.hashCkb(configCodec.encode(item.config)) === digest,
      "inconsistent pool history",
    );
    seen.add(point.txHash);
    if (item.phase === 0 && item.openedAt === 0n && !item.bets.length) {
      const data = cursor.tx.getWitnessArgs(Number(point.index))?.outputType;
      check(
        data?.startsWith("0x00000000") &&
          (!a.openedAt || a.openedAt === cursor.height),
        "missing opening witness",
      );
      const map = poolMap.decode(ccc.bytesFrom(data!).slice(4));
      validMap(a.config, map);
      return { current, opening: cursor, map };
    }
    const prev = cursor.tx.inputs[0]?.previousOutput;
    check(prev, "invalid predecessor");
    point = prev;
    const before = await read(prev, false);
    check(before.height <= cursor.height, "inverted block heights");
    cursor = before;
  }
}

export function admit(d: Deployment, current: Born, candidates: Born[]) {
  const a = readRound(d, current.cell),
    c = a.config,
    type = checkedType(d, current.cell);
  check(a.phase === 0, "round closed");
  const filtered = candidates.filter((b) => {
    const { terms: t } = readBet(d, b.cell);
    return (
      type.eq(checkedType(d, b.cell)) &&
      a.period === t.period &&
      t.choice < c.poolCount &&
      b.cell.cellOutput.capacity >= c.minStake &&
      b.height > (a.openedAt || current.height) &&
      b.timestamp <= c.betDeadline * 1000n &&
      timed(t.refundAfter, ABS) >= timed(c.sealDeadline, ABS)
    );
  });
  const roster: { height: bigint; b?: Born }[] = a.bets.map((x) => ({
    height: x.nums.born,
  }));
  for (const b of filtered) roster.push({ height: b.height, b });
  return roster
    .sort((x, y) => Number(x.height - y.height))
    .slice(0, c.maxBets)
    .flatMap((row) => (row.b ? [row.b] : []));
}
