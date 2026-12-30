import { createHash } from "node:crypto";
import {
  assert,
  r,
  b,
  ccc,
  btc,
  api,
  bitcoin,
  client,
  sleep,
  read,
} from "./core.mjs";
import { scan, verifyBlock } from "./recovery.mjs";

// The verified opening probe predates the seal. Starting here can include
// extra blocks. It cannot omit a payment made after the seal appeared.
async function lowerBound(probe, seal, instance) {
  const p = await r.loadBorn(client, probe.dep.outPoint, false);
  assert.equal(p.cell.cellOutput.type.hash(), instance);
  const prev = b.decodeClient(p.cell.outputData);
  if (p.height < seal.height && (await btc.hash(prev.height)) === prev.hash)
    return prev.height + 1;
  for await (const row of client.findTransactionsByType(
    p.cell.cellOutput.type,
    false,
    "desc",
    50,
  )) {
    if (row.isInput || row.blockNumber >= seal.height) continue;
    const born = await r.loadBorn(
      client,
      { txHash: row.txHash, index: row.cellIndex },
      false,
    );
    assert.equal(born.cell.cellOutput.type.hash(), instance);
    if (
      born.height >= seal.height ||
      ccc.bytesFrom(born.cell.outputData).length !== 113
    )
      continue;
    const u = b.decodeClient(born.cell.outputData);
    if ((await btc.hash(u.height)) === u.hash) return u.height + 1;
  }
  throw Error("no canonical SPV anchor");
}
const digest = (bytes) => createHash("sha256").update(bytes).digest();
async function request(path) {
  const prefer = read("policy.json").recoveryBlockApi;
  const res = await bitcoin.fetch(api + path, {}, prefer);
  if (!res.ok) {
    console.warn("Bitcoin API", res.status);
    throw Error("Bitcoin API unavailable");
  }
  return res;
}
export async function history({ probe, seal, instance, last, prior, save }) {
  const first = await lowerBound(probe, seal, instance);
  const ref = { outPoint: seal.cell.outPoint, blockHash: seal.blockHash };
  const script = Buffer.from(ccc.bytesFrom(r.commitmentScript(ref)));
  assert.equal(script.length, 38);
  const hash = (h) => btc.hash(h);
  return scan({
    first,
    last,
    seal: seal.blockHash,
    prior,
    save,
    hash,
    readBlock: async (h) => {
      // A full raw block without the exact script cannot contain this commitment.
      // Use the SDK to parse and validate every possible match.
      await sleep(1750);
      const id = await hash(h);
      const meta = await (await request("/block/" + id)).json();
      await sleep(1750);
      const raw = Buffer.from(
        await (await request("/block/" + id + "/raw")).arrayBuffer(),
      );
      verifyBlock(meta, h, id, raw);
      assert.equal(
        digest(digest(raw.subarray(0, 80)))
          .reverse()
          .toString("hex"),
        id,
      );
      if (!raw.includes(script)) return [];
      const hits = await r.scanCommitments(btc, h, h, ref);
      return hits.filter((x) => x.index > 0);
    },
  });
}
