import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { UniSat } from "@ckb-ccc/uni-sat";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { p2wpkh, TEST_NETWORK } from "@scure/btc-signer";
import * as race from "../../race-sdk/dist/index.js";
import network from "../../config/feed.testnet3.example.json";
import { eligible, auditBet, limit, reserve } from "./policy.mjs";

// Match the BTC wallet option in the player. No browser profile or extension is used.
export async function account(
  name: string,
  dir: string,
  guard = () => {
    throw Error("Signing disabled");
  },
) {
  const file = join(dir, name + ".key");
  const stat = fs.lstatSync(file);
  assert.ok(
    stat.isFile() && stat.size === 32 && !(stat.mode & 0o077),
    "Expected a private 32-byte test credential",
  );
  const secret = fs.readFileSync(file);
  const pub = secp256k1.getPublicKey(secret, true);
  const pubHex = Buffer.from(pub).toString("hex");
  const bitcoin = p2wpkh(pub, TEST_NETWORK).address;
  assert.ok(bitcoin?.startsWith("tb1q"));
  let used = false;
  const provider = {
    getChain: async () => ({ enum: "BITCOIN_TESTNET" }),
    getPublicKey: async () => pubHex,
    getAccounts: async () => [bitcoin],
    requestAccounts: async () => [bitcoin],
    async signMessage(message: string, type: string) {
      guard();
      assert.ok(
        !used &&
          type === "ecdsa" &&
          /^CKB \(Bitcoin Layer\) transaction: 0x[0-9a-f]{64}$/.test(message),
      );
      used = true;
      const sig = secp256k1.sign(ccc.messageHashBtcEcdsa(message), secret, {
        format: "recovered",
        prehash: false,
      });
      const base = Buffer.from([sig[0] + 31, ...sig.slice(1)]).toString(
        "base64",
      );
      assert.ok(ccc.verifyMessageBtcEcdsa(message, base, pubHex));
      return base;
    },
  };
  const client = new ccc.ClientPublicTestnet({
    url: network.ckbRpc,
    fallbacks: [],
  });
  const signer = new UniSat.Signer(client, provider, undefined, "btcTestnet");
  const address = await signer.getRecommendedAddressObj();
  assert.equal(address.prefix, "ckt");
  return {
    name,
    signer,
    lockHash: address.script.hash(),
    address: address.toString(),
    active: () => true,
    disconnect: () => secret.fill(0),
  };
}

export function protect(current, cfg, state, r, p, guard) {
  const client = current.signer.client;
  const send = client.sendTransaction.bind(client);
  client.sendTransaction = async (tx, ...rest) => {
    const bet = race.betCodec.decode(ccc.bytesFrom(tx.outputsData[0]).slice(1));
    const ours = (o, data) =>
      o.lock.hash() === current.lockHash && !o.type && data === "0x";
    const inputs = await Promise.all(
      tx.inputs.map((i) => race.loadBorn(client, i.previousOutput)),
    );
    const fee = await tx.getFee(client);
    const output = tx.outputs[0];
    auditBet(cfg, r, p, current.lockHash, {
      pool: output.type?.args,
      period: String(bet.terms.period),
      payout: bet.payoutLock.hash(),
      amount: output.capacity,
      choice: bet.terms.choice,
      fee,
      clean:
        inputs.length > 0 &&
        inputs.every(({ cell }) => ours(cell.cellOutput, cell.outputData)) &&
        tx.outputs.length <= 2 &&
        tx.outputs.slice(1).every((o, i) => ours(o, tx.outputsData[i + 1])),
    });
    const tip = await new race.BitcoinSource(network.bitcoinApi).height();
    const now = Math.floor(Date.now() / 1000);
    assert.ok(eligible(cfg, r, now, tip, 1), "Window closed");
    guard();
    limit(cfg, state, p.stakeCKB);
    const hash = tx.hash();
    reserve(state, r, p.account, {
      ...p,
      hash,
      submittedAt: now,
      pool: r.pool,
      period: r.period,
      openingRef: r.openingRef,
      lockHash: current.lockHash,
      feeShannons: String(fee),
    });
    return send(tx, ...rest);
  };
}
