import test from "node:test";
import assert from "node:assert/strict";
import { sampleWindow } from "./window.mjs";

function fixture() {
  let fork = "a",
    state;
  const reads = [];
  const btc = {
    hash: async (h) => fork + h,
    at: async (height, index) => {
      reads.push(height);
      assert.equal(index, 0);
      return { height, index, raw: fork + height };
    },
  };
  const cache = {
    load: () => state,
    store: (data) => {
      state = data;
    },
  };
  return {
    btc,
    cache,
    reads,
    run: (tip) => sampleWindow(btc, tip, cache),
    fork: () => {
      fork = "b";
    },
  };
}

test("sliding window drops the oldest six and reuses only canonical coinbases", async () => {
  const f = fixture();
  const first = await f.run(200);
  assert.equal(first.start, 103);
  assert.equal(first.last, 198);
  assert.equal(first.raw.length, 96);
  assert.equal(first.endHash, "a198");
  assert.deepEqual(await f.run(200), first);
  assert.equal(f.reads.length, 96);
  const next = await f.run(206);
  assert.equal(next.raw[0], "a109");
  assert.equal(next.raw.at(-1), "a204");
  assert.equal(next.raw.length, 96);
  assert.deepEqual(f.reads.slice(96), [199, 200, 201, 202, 203, 204]);
  f.fork();
  assert.ok((await f.run(206)).raw.every((x) => x.startsWith("b")));
  assert.equal(f.reads.length, 198);
});

test("a moving anchor or incomplete response cannot publish a stale window", async () => {
  const f = fixture();
  await f.run(200);
  const at = f.btc.at;
  f.btc.at = async (...args) => {
    f.fork();
    return at(...args);
  };
  await assert.rejects(f.run(201), /reorg/);
  assert.equal(f.cache.load().endHash, "a198");
  f.btc.at = async () => {
    throw Error("offline");
  };
  await assert.rejects(f.run(201), /offline/);
  await assert.rejects(f.run(95));
});

test("a lower tip, a gap or a different chain cannot reuse an unrelated sample", async () => {
  const f = fixture();
  await f.run(200);
  await f.run(199);
  assert.equal(f.reads.length, 192);
  const next = await f.run(400);
  assert.equal(f.reads.length, 288);
  assert.equal(next.raw[0], "a303");
  f.btc.at = async () => ({ height: 400, index: 1, raw: "invalid" });
  await assert.rejects(f.run(401));
  assert.equal(f.cache.load().last, 398);
});
