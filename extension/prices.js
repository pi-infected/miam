import { normalize } from "./shops.js";

const source = "https://prices.openfoodfacts.org";
const api = source + "/api/v1/prices";
const chain = /\b(?:leclerc|carrefour|auchan|intermarche|ecomarche|super u|hyper u|u express|utile|lidl|aldi|casino|monoprix|franprix|picard|netto|cora|match|grand frais|simply market)\b/;

async function cityCenter(address) {
  const query = new URLSearchParams({ codePostal: address.codePostal, fields: "nom,centre" });
  const response = await fetch(`https://geo.api.gouv.fr/communes?${query}`, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return null;
  const cities = await response.json();
  const city = cities.find(item => normalize(item.nom) === normalize(address.ville));
  const point = city?.centre?.coordinates;
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return null;
  return point;
}

async function readings(codeBarres, input, point) {
  const minimum = new Date(Date.now() - (input.joursMax ?? 180) * 86_400_000).toISOString().slice(0, 10);
  const query = new URLSearchParams({
    product_code: codeBarres,
    currency: "EUR",
    location__osm_address_country_code: "FR",
    price_is_discounted: "false",
    date__gte: minimum,
    order_by: "-date",
    size: "100",
  });
  if (point) {
    const [lon, lat] = point;
    query.set("lat", String(lat));
    query.set("lon", String(lon));
    query.set("radius_km", "25");
  }
  if (input.enseigne) query.set("location__osm_name__like", input.enseigne);
  async function fetchPage(page) {
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    const response = await fetch(`${api}?${params}`, {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(7500),
    });
    if (!response.ok) throw new Error(`Open Prices répond HTTP ${response.status}.`);
    const result = await response.json();
    if (!Array.isArray(result.items)) throw new Error("Réponse Open Prices inattendue.");
    return result;
  }
  const first = await fetchPage(1);
  const pages = Math.min(first.pages ?? 1, 3);
  const next = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) => fetchPage(index + 2)));
  const items = [first, ...next].flatMap(result => result.items);
  const byStore = new Map();
  for (const item of items) {
    if (item.product_code !== codeBarres || item.currency !== "EUR" ||
        item.price_is_discounted !== false || !item.proof_id || !item.location ||
        item.price_per != null || !Number.isFinite(item.price) || item.price <= 0 ||
        byStore.has(item.location.id)) continue;
    byStore.set(item.location.id, item);
  }
  return { items: [...byStore.values()], complet: (first.pages ?? 1) <= 3 };
}

export function createComparator(input, address) {
  let point;
  const queries = new Map();

  async function load(codeBarres) {
    point ??= address ? cityCenter(address).catch(() => null) : Promise.resolve(null);
    const national = readings(codeBarres, input);
    const nearby = point.then(center => center ? readings(codeBarres, input, center).catch(() => null) : null);
    return Promise.all([national, nearby]);
  }

  return async (codeBarres, prixOffreCentimes) => {
    if (!queries.has(codeBarres)) queries.set(codeBarres, load(codeBarres));
    const [national, nearby] = await queries.get(codeBarres);
    return summarize(codeBarres, prixOffreCentimes, input, address, national, nearby);
  };
}

export function compare(codeBarres, prixOffreCentimes, input, address) {
  return createComparator(input, address)(codeBarres, prixOffreCentimes);
}

function summarize(codeBarres, prixOffreCentimes, input, address, national, nearby) {
  const local = nearby?.items ?? [];
  const data = local.length ? local : national.items;
  function observation(item) {
    const prixCentimes = Math.round(item.price * 100);
    return {
      magasin: item.location.osm_name ?? null,
      ville: item.location.osm_address_city ?? null,
      codePostal: item.location.osm_address_postcode ?? null,
      date: item.date,
      prixCentimes,
      ecartCentimes: prixOffreCentimes == null ? null : prixCentimes - prixOffreCentimes,
      source: `${api}/${item.id}`,
    };
  }
  function cheapest(items) {
    const lowest = items.reduce((best, item) => {
      const location = item.location;
      const largeChain = chain.test(normalize(`${location.osm_brand ?? ""} ${location.osm_name ?? ""}`));
      return largeChain && (!best || item.price < best.price) ? item : best;
    }, null);
    return lowest ? observation(lowest) : null;
  }
  return {
    codeBarres,
    produit: data[0]?.product?.product_name ?? data[0]?.product_name ?? null,
    format: data[0]?.product?.product_quantity ?? null,
    source,
    zone: local.length ? `25 km autour de ${address.ville}` : "France",
    joursMax: input.joursMax ?? 180,
    prixOffreCentimes: prixOffreCentimes ?? null,
    comparaisons: data.slice(0, 8).map(observation),
    minimumGrandesEnseignesFrance: cheapest(national.items),
    minimumGrandesEnseignesLocal: cheapest(local),
    relevesFranceComplets: national.complet,
    relevesLocauxComplets: nearby?.complet ?? null,
  };
}
