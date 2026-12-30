import assert from "node:assert/strict";

// Requests stay inside the configured Testnet3 APIs. Every origin must prove
// its network before it receives an address or a signed transaction.
export function sources(primary, fallbacks, genesis, request = fetch) {
  assert.match(genesis, /^[0-9a-f]{64}$/);
  assert.ok(Array.isArray(fallbacks) && fallbacks.length > 0);
  const roots = [primary, ...fallbacks].map((value) => {
    const u = new URL(value);
    assert.ok(
      u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash,
    );
    return u.href.replace(/\/+$/, "");
  });
  assert.equal(
    new Set(roots.map((x) => new URL(x).hostname)).size,
    roots.length,
    "duplicate provider",
  );
  const verified = new Map(),
    cooldown = new Map();
  async function send(root, path, init = {}) {
    const timeout = AbortSignal.timeout(path.endsWith("/raw") ? 18000 : 7000);
    const signal = init.signal
      ? AbortSignal.any([init.signal, timeout])
      : timeout;
    return request(root + path, {
      ...init,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal,
    });
  }
  async function checked(root, path, init) {
    if (!verified.has(root)) {
      const pending = send(root, "/block-height/0")
        .then(async (res) => {
          assert.ok(
            res.ok && (await res.text()).trim() === genesis,
            "wrong Bitcoin network",
          );
        })
        .catch((e) => {
          verified.delete(root);
          throw e;
        });
      verified.set(root, pending);
    }
    await verified.get(root);
    if (path === "/block-height/0") return new Response(genesis);
    return send(root, path, init);
  }
  function order(prefer) {
    return roots
      .slice()
      .sort(
        (a, b) =>
          Number(cooldown.get(a) > Date.now()) -
            Number(cooldown.get(b) > Date.now()) ||
          Number(b === prefer) - Number(a === prefer),
      );
  }
  async function read(url, init = {}, prefer) {
    assert.ok(
      url.startsWith(primary + "/") && (!init.method || init.method === "GET"),
    );
    const path = url.slice(primary.length);
    assert.ok(!path.includes("..") && !path.startsWith("//"));
    let missing;
    for (const root of order(prefer)) {
      try {
        const res = await checked(root, path, init);
        if (res.ok) {
          const bytes = await res.arrayBuffer();
          assert.ok(bytes.byteLength > 0);
          if (!path.endsWith("/raw"))
            assert.ok(
              !/^\s*</.test(
                Buffer.from(
                  bytes,
                  0,
                  Math.min(80, bytes.byteLength),
                ).toString(),
              ),
            );
          return new Response(bytes, {
            status: res.status,
            headers: res.headers,
          });
        }
        if (res.status === 404) {
          missing = res;
          continue;
        }
        await res.body?.cancel();
        console.warn("Bitcoin read", new URL(root).hostname, res.status);
      } catch (e) {
        if (init.signal?.aborted) throw e;
        console.warn("Bitcoin read", new URL(root).hostname, e.name);
      }
      cooldown.set(root, Date.now() + 60000);
    }
    if (missing) return missing;
    throw Error("Bitcoin providers unavailable");
  }
  async function broadcast(body, txid) {
    assert.match(body, /^(?:[0-9a-f]{2})+$/);
    assert.match(txid, /^[0-9a-f]{64}$/);
    for (const root of order()) {
      try {
        const res = await checked(root, "/tx", {
          method: "POST",
          body,
          headers: { "content-type": "text/plain" },
        });
        const accepted = res.ok && (await res.text()).trim() === txid;
        console.log(
          "Bitcoin broadcast",
          new URL(root).hostname,
          res.status,
          accepted,
        );
        if (accepted) return;
        if (!res.ok) await res.body?.cancel();
      } catch (e) {
        console.warn("Bitcoin broadcast", new URL(root).hostname, e.name);
      }
    }
    throw Error("Bitcoin submission unresolved");
  }
  // An unavailable endpoint contributes no evidence. Any conflicting
  // observation blocks the decision, including when a third source agrees.
  async function agreeOn(observe) {
    const votes = await Promise.all(
      roots.map((root) => observe(root).catch(() => null)),
    );
    return (
      !votes.includes(false) && votes.filter((v) => v === true).length >= 2
    );
  }
  async function agree(height, hash) {
    assert.ok(Number.isSafeInteger(height) && height >= 0);
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.ok(
      await agreeOn(async (root) => {
        const res = await checked(root, "/block-height/" + height);
        if (!res.ok) return null;
        return (await res.text()).trim() === hash;
      }),
      "Bitcoin checkpoint lacks independent confirmation",
    );
  }
  async function absent(row) {
    assert.match(row.txid, /^[0-9a-f]{64}$/);
    const inputs = row.inputs ?? [row.input];
    assert.ok(inputs.length > 0 && inputs.length <= 4);
    return agreeOn(async (root) => {
      const res = await checked(root, "/tx/" + row.txid);
      await res.body?.cancel();
      if (res.ok) return false;
      if (res.status !== 404) return null;
      for (const input of inputs) {
        assert.match(input, /^[a-f0-9]{64}:[0-9]+$/);
        const [txid, vout] = input.split(":");
        const out = await checked(root, "/tx/" + txid + "/outspend/" + vout);
        if (!out.ok) return null;
        if ((await out.json()).spent !== false) return false;
      }
      return true;
    });
  }
  return { fetch: read, broadcast, agree, absent };
}
