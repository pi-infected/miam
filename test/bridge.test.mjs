import { strict as assert } from "node:assert";
import { test } from "node:test";
import { startBridge } from "../bridge.mjs";

test("la passerelle traite les demandes concurrentes dans l’ordre", async t => {
  const bridge = await startBridge("test-token", 0);
  t.after(() => bridge.close());
  function post(path, body, token = "test-token") {
    return fetch(`http://127.0.0.1:${bridge.port}/jobs/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ browser: "test-browser", ...body }),
    });
  }

  const search = bridge.run("chercher_offres", { page: 2 });
  assert.equal((await post("next", {}, "wrong-token")).status, 401);
  const queued = new AbortController();
  const cancelled = assert.rejects(bridge.run("lire_panier", {}, queued.signal), /Annulé/);
  const writeSignal = new AbortController();
  const write = bridge.run("preparer_panier", {}, writeSignal.signal);
  const read = bridge.run("lire_panier", {});
  queued.abort(new Error("Annulé"));
  await cancelled;

  const first = await (await post("next", {})).json();
  assert.equal(first.operation, "chercher_offres");
  assert.equal(first.input.page, 2);
  assert.equal(first.opaqueOfferIds, true);
  assert.equal((await post("next", {})).status, 204);
  assert.equal((await post("result", { id: first.id, browser: "other-browser" })).status, 404);
  assert.equal((await post("result", { id: first.id, value: { offres: [] } })).status, 204);
  assert.deepEqual(await search, { offres: [] });

  const second = await (await post("next", {})).json();
  assert.equal(second.operation, "preparer_panier");
  writeSignal.abort(new Error("Annulé après envoi"));
  assert.equal((await post("next", {})).status, 204);
  assert.equal((await post("result", { id: second.id, value: { etat: "ajout_confirme" } })).status, 204);
  assert.deepEqual(await write, { etat: "ajout_confirme" });

  const third = await (await post("next", {})).json();
  assert.equal(third.operation, "lire_panier");
  assert.equal((await post("result", { id: first.id, value: { offres: [] } })).status, 404);
  assert.equal((await post("result", { id: third.id, value: { articles: [] } })).status, 204);
  assert.deepEqual(await read, { articles: [] });
});

test("une interrogation en attente reçoit la prochaine demande", async t => {
  const bridge = await startBridge("test-token", 0);
  t.after(() => bridge.close());
  function post(path, body) {
    return fetch(`http://127.0.0.1:${bridge.port}/jobs/${path}`, {
      method: "POST",
      headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
      body: JSON.stringify({ browser: "test-browser", ...body }),
    });
  }

  const poll = post("next", { wait: true });
  const held = await Promise.race([
    poll.then(() => false),
    new Promise(resolve => setTimeout(() => resolve(true), 75)),
  ]);
  assert.equal(held, true);
  const pending = bridge.run("lire_panier", {});
  const dispatched = await (await poll).json();
  assert.equal(dispatched.operation, "lire_panier");
  assert.equal((await post("result", { id: dispatched.id, value: { articles: [] } })).status, 204);
  assert.deepEqual(await pending, { articles: [] });
});
