import assert from "node:assert/strict";
import test from "node:test";
import { sources } from "./bitcoin-sources.mjs";
const a = "https://a.example/api",
  b = "https://b.example/api",
  c = "https://c.example/api",
  g = "0".repeat(64),
  id = "1".repeat(64);
function setup(f, extra = [b]) {
  return sources(a, extra, g, async (url, opts) =>
    url.endsWith("/block-height/0") ? new Response(g) : f(url, opts),
  );
}
test("R-56 | fail over after network failure, timeout, throttle or outage", async () => {
  for (const status of [0, 429, 502, 503, 404]) {
    const p = setup((url) => {
      if (url.startsWith(a)) {
        if (!status) throw Error("timeout");
        return new Response("", { status });
      }
      return new Response("5418634");
    });
    assert.equal(
      await (await p.fetch(a + "/blocks/tip/height")).text(),
      "5418634",
    );
  }
});
test("R-56 | never send outside configured origins or to another network", async () => {
  let sent = false;
  const p = sources(a, [b], g, async (url) => {
    if (url.startsWith(a)) throw Error("offline");
    if (url.endsWith("/block-height/0")) return new Response(id);
    sent = true;
    return new Response(id);
  });
  await assert.rejects(p.broadcast("abcd", id));
  assert.equal(sent, false);
  await assert.rejects(p.fetch(c + "/tx"));
  assert.throws(() => sources(a, ["http://b.example/api"], g));
  assert.throws(() => sources(a, [a + "/"], g));
});
test("R-56 | only relay the same signed transaction and verify its txid", async () => {
  const sent = [];
  const p = setup((url, o) => {
    sent.push([url, o.method, o.body]);
    return new Response(url.startsWith(a) ? g : id);
  });
  await p.broadcast("aa55", id);
  assert.deepEqual(sent, [
    [a + "/tx", "POST", "aa55"],
    [b + "/tx", "POST", "aa55"],
  ]);
  await assert.rejects(setup(() => new Response(g)).broadcast("aa55", id));
});
test("R-58 | missing and unspent must agree. One outage is insufficient evidence", async () => {
  const row = { txid: id, inputs: [g + ":0"] };
  const response = (url) =>
    url.includes("outspend")
      ? Response.json({ spent: false })
      : new Response("", { status: 404 });
  assert.ok(await setup(response).absent(row));
  for (const status of [200, 429, 500])
    assert.ok(
      !(await setup((url) =>
        url.startsWith(a) ? response(url) : new Response("", { status }),
      ).absent(row)),
    );
  assert.ok(
    !(await setup((url) =>
      url.startsWith(b) && url.includes("outspend")
        ? Response.json({ spent: true })
        : response(url),
    ).absent(row)),
  );
  assert.ok(
    await setup(
      (url) =>
        url.startsWith(a) ? new Response("", { status: 503 }) : response(url),
      [b, c],
    ).absent(row),
  );
  assert.ok(
    !(await setup(
      (url) => (url.startsWith(a) ? new Response("found") : response(url)),
      [b, c],
    ).absent(row)),
  );
});
test("R-59 | stop on conflicting Bitcoin anchors", async () => {
  await setup(() => new Response(id)).agree(10, id);
  await assert.rejects(
    setup((url) => new Response(url.startsWith(b) ? g : id)).agree(10, id),
  );
  await assert.rejects(
    setup((url) =>
      url.startsWith(b) ? new Response("", { status: 503 }) : new Response(id),
    ).agree(10, id),
  );
});
test("R-56 | require a second host and reject non-API HTML", async () => {
  assert.throws(() => sources(a, [], g));
  const p = setup(
    (url) =>
      new Response(url.startsWith(a) ? "<html>unavailable</html>" : "5418634"),
  );
  assert.equal(
    await (await p.fetch(a + "/blocks/tip/height")).text(),
    "5418634",
  );
});
test("R-56 | HTTP errors do not establish absence even with unspent inputs", async () => {
  const row = { txid: id, inputs: [g + ":0"] };
  const p = setup((url) =>
    url.includes("/outspend/")
      ? Response.json({ spent: false })
      : new Response(null, { status: url.startsWith(a) ? 404 : 429 }),
  );
  assert.equal(await p.absent(row), false);
});
