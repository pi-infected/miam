import { strict as assert } from "node:assert";
import { test } from "node:test";
import { compare, createComparator } from "../extension/prices.js";

test("la comparaison garde les relevés hors promotion du même GTIN", async t => {
  const codeBarres = "3019081239886";
  const observation = {
    id: 21,
    product_code: codeBarres,
    currency: "EUR",
    price_is_discounted: false,
    price_per: null,
    price: 2.71,
    proof_id: 10,
    date: "2026-10-16",
    location: { id: 1, osm_name: "E. Leclerc", osm_address_city: "Nancy" },
  };
  const fetch = t.mock.method(globalThis, "fetch", url => {
    const request = new URL(url);
    const query = request.searchParams;
    if (request.hostname === "geo.api.gouv.fr") {
      assert.deepEqual([...query.keys()], ["codePostal", "fields"]);
      assert.equal(query.get("codePostal"), "69003");
      return Promise.resolve(Response.json([{ nom: "Lyon", centre: { coordinates: [4.8351, 45.758] } }]));
    }
    assert.equal(query.get("product_code"), codeBarres);
    assert.equal(query.get("location__osm_name__like"), "Leclerc");
    assert.equal(query.get("price_is_discounted"), "false");
    if (query.has("radius_km")) {
      assert.equal(query.get("lat"), "45.758");
      assert.equal(query.get("lon"), "4.8351");
    }
    const items = query.has("radius_km")
      ? [{ ...observation, product_code: "3019081235598" }]
      : [
          { ...observation, id: 12, price_is_discounted: true },
          { ...observation, id: 13, price_per: "KILOGRAM" },
          { ...observation, id: 14, proof_id: null },
          observation,
          { ...observation, id: 22, date: "2026-09-01", price: 2.20 },
        ];
    return Promise.resolve(Response.json({ items }));
  });
  const result = await compare(codeBarres, 250, { enseigne: "Leclerc", joursMax: 365 },
    { rue: "1 rue de Test", codePostal: "69003", ville: "Lyon" });
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(result.zone, "France");
  assert.deepEqual(result.comparaisons, [{
    magasin: "E. Leclerc", ville: "Nancy", codePostal: null, date: "2026-10-16",
    prixCentimes: 271, ecartCentimes: 21, source: "https://prices.openfoodfacts.org/api/v1/prices/21",
  }]);
});

test("le minimum retient le dernier relevé de chaque grande enseigne", async t => {
  const product_code = "3019081239886";
  function item(id, price, locationId, osm_brand, osm_name) {
    return { id, price, product_code, currency: "EUR", price_is_discounted: false,
      date: "2026-10-16", proof_id: id, location: { id: locationId, osm_name, osm_brand } };
  }
  t.mock.method(globalThis, "fetch", url => {
    const query = new URL(url).searchParams;
    const items = query.get("page") === "1"
      ? [item(10, 2.71, 1, "E.Leclerc", "Leclerc"), item(11, 1.50, 2, null, "Épicerie indépendante")]
      : [item(12, 1.20, 1, "E.Leclerc", "Leclerc"), item(13, 2.45, 3, "Intermarché", "Intermarché")];
    return Promise.resolve(Response.json({ pages: 2, items }));
  });
  const result = await compare(product_code, 230, {});
  assert.equal(result.minimumGrandesEnseignesFrance.prixCentimes, 245);
  assert.equal(result.minimumGrandesEnseignesFrance.magasin, "Intermarché");
  assert.equal(result.minimumGrandesEnseignesLocal, null);
  assert.equal(result.relevesFranceComplets, true);
});

test("deux offres du même GTIN partagent le relevé tout en gardant leur écart", async t => {
  const codeBarres = "3019081239886";
  const fetch = t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({
    items: [{
      id: 21, product_code: codeBarres, currency: "EUR", price_is_discounted: false,
      price: 2.71, proof_id: 10, date: "2026-10-16", location: { id: 1, osm_name: "E. Leclerc" },
    }],
  })));
  const compareProduct = createComparator({});
  const results = await Promise.all([compareProduct(codeBarres, 250), compareProduct(codeBarres, 200)]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(results.map(result => result.minimumGrandesEnseignesFrance.ecartCentimes), [21, 71]);
});
