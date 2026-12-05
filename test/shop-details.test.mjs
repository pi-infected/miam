import { strict as assert } from "node:assert";
import { test } from "node:test";
import { otherProductDetails } from "../extension/shops.js";

test("Official Vegan Shop peut publier le GTIN d’une unité sur la fiche d’un lot", () => {
  function documentWithTitle(title) {
    return {
      querySelector: selector => selector === "main h1, #main h1, h1" ? { textContent: title } : null,
      querySelectorAll: selector => selector === 'script[type="application/ld+json"]'
        ? [{ textContent: '{"@type":"Product","gtin13":"4006613002994"}' }] : [],
    };
  }
  const single = otherProductDetails("vegan", documentWithTitle("Calendrier de l’Avent Vegan - 75g"));
  const bundle = otherProductDetails("vegan", documentWithTitle("Lot de 6x Calendriers de l’Avent Vegan - 6x75g"));
  assert.equal(single.codeBarres, "4006613002994");
  assert.equal(bundle.codeBarres, null);
  assert.match(bundle.motifCodeBarres, /format du lot/);
});
