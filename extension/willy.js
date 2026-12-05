import { collections } from "./rayons.js";
import {
  shops, shopInfo, fetchPage, pageContent, cents, normalize, content,
  otherCatalog, otherProductDetails, publishedGtin, isGtin,
} from "./shops.js";
import { createComparator } from "./prices.js";
import { deliveryDestination } from "./address.js";
import { nativeDepartments } from "./departments.js";

const origin = shops.willy.origin;
const shippingPath = "/pages/livraison";
const defaultCategories = ["sale", "sucre", "boissons"];

const html = path => pageContent(shops.willy, path);

function collectionId(link) {
  return /^\/collections\/([a-z0-9][a-z0-9_-]*)$/.exec(link?.getAttribute("href"))?.[1];
}

async function departmentsByShop(key) {
  const shop = shops[key];
  if (!shop) throw new Error("Cette boutique n’est plus disponible dans Miam.");
  if (key !== "willy") {
    const rayons = (await nativeDepartments(key)).map(({ path, ...rayon }) => rayon);
    return { boutique: shop.nom, boutiqueId: key, source: shop.origin + shop.catalogue,
      nombreRayons: rayons.length, rayons };
  }
  const document = await html("/");
  const links = document.querySelectorAll(
    '.mm-header-mega-menu a[href^="/collections/"], .mm-menu-mobile-content a[href^="/collections/"]'
  );
  const departments = new Map();
  for (const link of links) {
    const id = collectionId(link);
    const name = content(link.querySelector(".mm-header-mega-menu-link-title") ?? link);
    if (!id || !name || departments.has(id)) continue;
    const group = link.closest("div.mm-header-mega-menu-second-link");
    const root = link.closest("div.mm-header-mega-menu-first-link");
    const parent = [
      collectionId(group?.querySelector("a.mm-header-mega-menu-links-title")),
      collectionId(root?.querySelector("a.mm-header-mega-menu-first-link-info")),
    ].find(candidate => candidate && candidate !== id);
    departments.set(id, { id, nom: name, ...(parent ? { parent } : {}) });
  }
  if (!departments.size) throw new Error("Menu des rayons Willy introuvable.");
  return {
    boutique: "Willy anti-gaspi",
    boutiqueId: key,
    source: origin + "/",
    nombreRayons: departments.size,
    rayons: [...departments.values()],
  };
}

function selectedShops(input) {
  if (input.boutiques !== undefined && input.boutique) throw new Error("Indique boutique ou boutiques.");
  if (input.boutique && input.boutique !== "toutes") return { keys: [input.boutique], grouped: false };
  const keys = Array.isArray(input.boutiques) ? [...new Set(input.boutiques)] : Object.keys(shops);
  return { keys, grouped: true };
}

function groupedShops(keys, read) {
  return Promise.all(keys.map(async key => {
    try {
      return await read(key);
    } catch (error) {
      return { boutiqueId: key, boutique: shops[key]?.nom ?? key, erreur: error.message };
    }
  }));
}

async function listDepartments(input) {
  const { keys, grouped } = selectedShops(input);
  if (!grouped) return departmentsByShop(keys[0]);
  return { resultats: await groupedShops(keys, departmentsByShop) };
}

function offerId(variantId, key = "willy") {
  return `${key}-${BigInt(variantId).toString(36)}`;
}

function getRecentOffer(recentOffers, id) {
  const offer = recentOffers.get(/^\d+$/.test(id) ? offerId(id) : id);
  if (!offer || offer.expires <= Date.now()) {
    throw new Error(`Offre ${id} absente de la recherche récente. Relance la recherche.`);
  }
  return offer;
}

async function catalog(key, category, page, path) {
  if (key !== "willy") return otherCatalog(key, page, path);
  const slug = Object.hasOwn(collections, category) ? collections[category] : category;
  const collectionPath = `/collections/${slug}`;
  const document = await html(page === 1 ? collectionPath : `${collectionPath}?page=${page}`);
  const grid = document.querySelector(".mm-collection-grid");
  if (!grid) throw new Error("Catalogue Willy indisponible ou présentation modifiée.");
  return [...grid.querySelectorAll(".mm-product-card[data-cart-item-id]")].flatMap(card => {
    const id = card.dataset.cartItemId;
    const stock = Number(card.dataset.maxQuantity);
    const title = content(card.querySelector(".mm-product-card-infos-title"));
    const price = cents(card.querySelector(".mm-product-card-infos-price")?.textContent);
    const reference = cents(card.querySelector(".mm-product-card-infos-old-price")?.textContent);
    const productPath = card.querySelector("a.mm-product-card-image-container")?.getAttribute("href");
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(stock) || stock < 1 || !title ||
        price === null || !/^\/products\/[\w-]+$/.test(productPath)) return [];
    const amountSaved = reference > price ? reference - price : 0;
    return [{
      id, title, category, price, reference: amountSaved ? reference : null, amountSaved,
      discountPercent: amountSaved ? Math.round(amountSaved * 100 / reference) : null,
      unitPrice: content(card.querySelector(".mm-product-card-prix_unitaire")) || null,
      bestBefore: card.querySelector("[data-ddm-date]")?.dataset.ddmDate || null,
      stock, url: origin + productPath,
    }];
  });
}

async function shippingRates(key) {
  if (key === "mas") return [{ from: 0, fee: shops.mas.fraisDomicileCentimes }];
  if (shops[key].baremeDomicile) return shops[key].baremeDomicile;
  if (key !== "willy") return null;
  const document = await html(shippingPath);
  for (const table of document.querySelectorAll("table")) {
    const [header, ...rows] = [...table.rows];
    if (!header) continue;
    const column = [...header.cells].findIndex(cell => normalize(content(cell)).includes("domicile"));
    if (column < 1 || rows.length < 2) continue;
    const thresholds = rows.map((row, index) => {
      const label = content(row.cells[0]);
      const firstAmount = label.match(/\d+(?:[,.]\d{2})?(?=\s*€)/)?.[0];
      return {
        from: index === 0 && normalize(label).startsWith("moins de") ? 0 : cents(firstAmount),
        fee: cents(content(row.cells[column])),
      };
    });
    if (thresholds[0].from === 0 && thresholds.every(({ from, fee }, i) =>
      from !== null && fee !== null && (i === 0 || from > thresholds[i - 1].from)
    )) return thresholds;
  }
  throw new Error("Barème de livraison à domicile Willy introuvable.");
}

async function homeQuote(key, address) {
  const query = new URLSearchParams({
    "shipping_address[address1]": address.rue,
    "shipping_address[zip]": address.codePostal,
    "shipping_address[city]": address.ville,
    "shipping_address[country]": "France",
  });
  const response = await fetchPage(shops[key], `/cart/shipping_rates.json?${query}`);
  const { shipping_rates: rates } = await response.json();
  const home = rates.flatMap(rate => {
    const name = rate.name ?? "";
    const price = cents(rate.price);
    const label = normalize(name);
    const home = /^(?:domicile|livraison (?:a )?domicile)\b/.test(label) ||
      (key === "mas" && label.includes("colissimo") && !/relais|locker|pickup/.test(label));
    if (!home || price === null) return [];
    return [{ name, price }];
  });
  return home.sort((a, b) => a.price - b.price)[0] ?? null;
}

function delivery(key, rates, subtotal, address, quote) {
  const fee = quote === null ? null : quote?.price ?? rates?.findLast(rate => rate.from <= subtotal)?.fee ?? null;
  return {
    ...deliveryDestination(address),
    disponibleAuCodePostal: quote === undefined ? null : Boolean(quote),
    fraisEstimesCentimes: fee,
    totalEstimeCentimes: fee === null ? null : subtotal + fee,
    sourceFrais: quote ? "tarif_marchand_code_postal" : fee === null ? null : "bareme_public",
    optionMarchand: quote?.name ?? null,
    tarifs: shops[key].origin + shops[key].tarifs,
  };
}

export function isPackTitle(value) {
  const title = normalize(value);
  return /\b(?:lot|lots|pack|packs|panier|paniers|colis|coffret|coffrets|assortiment|assortiments|box)\b/.test(title) ||
    /\b(?:[2-9]|[1-9]\d+)\s*[x×]\s*\d/.test(title) ||
    /\b[x×]\s*(?:[2-9]|[1-9]\d+)\s*(?:pieces|unites|sachets|bouteilles|boites)?\s*$/.test(title);
}

function searchGroups(recherche) {
  const values = Array.isArray(recherche) ? [...new Set(recherche)] : [recherche];
  return values.map(value => {
    const alternatives = normalize(value ?? "").split("|").map(part => part.trim()).filter(Boolean)
      .map(part => part.split(/\s+/));
    if (value && !alternatives.length) throw new Error("Indique au moins un mot à rechercher.");
    return { recherche: value, alternatives };
  });
}

async function searchShop(key, input, recentOffers, formatId, address, packsOnly, queries) {
  const shop = shops[key];
  if (!shop) throw new Error("Cette boutique n’est plus disponible dans Miam.");
  const categories = input.categorie
    ? [...new Set([input.categorie].flat())]
    : key === "willy" ? packsOnly ? ["all"] : defaultCategories : ["anti-gaspi"];
  const native = key !== "willy" && categories.some(category => category !== "anti-gaspi")
    ? new Map((await nativeDepartments(key)).map(department => [department.id, department])) : new Map();
  for (const category of categories) {
    if (key !== "willy" && category !== "anti-gaspi" && !native.has(category)) {
      throw new Error(`Rayon inconnu : ${category}. Utilise lister_rayons pour cette boutique.`);
    }
  }

  const page = input.page ?? 1;
  const count = input.nombrePages ?? (packsOnly ? 3 : 1);
  if (page + count - 1 > 30) throw new Error("La dernière page demandée doit être comprise entre 1 et 30.");
  const pages = Array.from({ length: count }, (_, index) => page + index);
  const sources = pages.flatMap(page => categories.map(categorie => ({ categorie, page })));
  const verify = category => key !== "fourche" && native.get(category)?.antiGaspi === false;
  const needsVerification = categories.some(verify);
  const antiGaspiPages = needsVerification ? [1, 2, 3, 4, 5] : [];
  const reads = new Map();
  function read(categorie, page, path) {
    const location = key === "willy" && Object.hasOwn(collections, categorie)
      ? collections[categorie] : path ?? categorie;
    const id = `${location}:${page}`;
    if (!reads.has(id)) reads.set(id, catalog(key, categorie, page, path));
    return reads.get(id);
  }

  const ratesRequest = shippingRates(key).catch(() => null);
  const [results, rates, reference, panier] = await Promise.all([
    Promise.allSettled(sources.map(source => read(source.categorie, source.page, native.get(source.categorie)?.path))),
    ratesRequest,
    Promise.allSettled(antiGaspiPages.map(page => read("anti-gaspi", page))),
    input.inclurePanier && shop.panierMiam
      ? Promise.all([readCart(key), ratesRequest])
        .then(([cart, fees]) => summarize(key, cart, fees, formatId, address))
        .catch(error => ({ erreur: error.message }))
      : undefined,
  ]);
  if (results.every(result => result.status === "rejected")) throw results[0].reason;
  if (needsVerification && reference.every(result => result.status === "rejected")) throw reference[0].reason;
  const antiGaspi = new Map();
  for (const [index, result] of reference.entries()) {
    if (result.status !== "fulfilled") continue;
    for (const offer of result.value) {
      const path = new URL(offer.url).pathname;
      const current = antiGaspi.get(path);
      if (!current || offer.price < current.offer.price) {
        antiGaspi.set(path, { offer, page: antiGaspiPages[index] });
      }
    }
  }

  const now = Date.now();
  const found = new Map();
  for (const [index, result] of results.entries()) {
    if (result.status !== "fulfilled") continue;
    const source = sources[index];
    const verifySource = verify(source.categorie);
    for (const item of result.value) {
      const match = verifySource ? antiGaspi.get(new URL(item.url).pathname) : null;
      if (verifySource && !match) continue;
      const offer = match?.offer ?? item;
      if (packsOnly && !isPackTitle(offer.title)) continue;
      if (offer.price > (input.prixMaxCentimes ?? Infinity)) continue;
      if ((offer.discountPercent ?? 0) < (input.remiseMinPourcent ?? 0)) continue;
      if (found.has(offer.id)) continue;
      const lecture = match ? { categorie: "anti-gaspi", page: match.page }
        : { ...source, path: native.get(source.categorie)?.path };
      found.set(offer.id, { ...offer, key, category: source.categorie, lecture });
    }
  }

  const ranked = [...found.values()].sort((a, b) =>
    (b.discountPercent ?? 0) - (a.discountPercent ?? 0) ||
    b.amountSaved - a.amountSaved || a.price - b.price
  ).map(offer => ({ offer, title: normalize(offer.title) }));
  const batch = Array.isArray(input.recherche);
  const limite = input.limite ?? (batch ? 4 : packsOnly ? 60 : 12);
  const buckets = queries.map(({ recherche, alternatives }) => {
    const matches = ranked.filter(({ title }) =>
      !alternatives.length || alternatives.some(words => words.every(word => title.includes(word))));
    const offers = matches.slice(0, limite).map(({ offer }) => {
      recentOffers.set(offerId(offer.id, key), { ...offer, expires: now + 15 * 60_000 });
      return {
        id: formatId(offer.id, key), nom: offer.title, categorie: offer.category, url: offer.url,
        prixCentimes: offer.price, prixReferenceMarchandCentimes: offer.reference,
        remisePourcent: offer.discountPercent, prixUnitaireAffiche: offer.unitPrice,
        ddmAffichee: offer.bestBefore,
      };
    });
    return { ...(batch ? { recherche } : {}), nombreCorrespondances: matches.length,
      [packsOnly ? "packs" : "offres"]: offers };
  });

  const pagesLues = sources.filter((_, index) => results[index].status === "fulfilled");
  const pagesIndisponibles = sources.filter((_, index) => results[index].status === "rejected");
  return {
    boutique: shop.nom,
    boutiqueId: key,
    devise: "EUR",
    page,
    categoriesLues: categories.filter(category => pagesLues.some(source => source.categorie === category)),
    categoriesIndisponibles: categories.filter(category => pagesLues.every(source => source.categorie !== category)),
    pagesLues,
    pagesIndisponibles,
    ...(needsVerification ? {
      verificationAntiGaspi: {
        pagesLues: antiGaspiPages.filter((_, index) => reference[index].status === "fulfilled"),
        pagesIndisponibles: antiGaspiPages.filter((_, index) => reference[index].status === "rejected"),
      },
    } : {}),
    livraison: { ...shopInfo(key, address).livraison, baremeCentimes: rates },
    ...(panier === undefined ? {} : { panier }),
    ...(batch ? { recherches: buckets } : buckets[0]),
  };
}

async function search(input, recentOffers, formatId, address, packsOnly = false) {
  const { keys, grouped } = selectedShops(input);
  if (input.categorie && keys.length !== 1) throw new Error("Sélectionne une boutique pour cibler des rayons.");
  const queries = searchGroups(input.recherche);
  const now = Date.now();
  for (const [id, offer] of recentOffers) {
    if (offer.expires <= now) recentOffers.delete(id);
  }
  const read = key => searchShop(key, input, recentOffers, formatId, address, packsOnly, queries);
  if (!grouped) return read(keys[0]);
  const resultats = await groupedShops(keys, read);
  return { devise: "EUR", resultats };
}

async function readProduct(offer) {
  const url = new URL(offer.url);
  const document = await pageContent(shops[offer.key], url.pathname + url.search);
  if (offer.key !== "willy") {
    return { composition: null, allergenes: null,
      ...otherProductDetails(offer.key, document, url.pathname.split("/").at(-1), offer.id) };
  }
  const sections = new Map([...document.querySelectorAll(".mm-product-info-dropdown")].map(section => [
    normalize(content(section.querySelector(".mm-product-info-title"))),
    content(section.querySelector(".mm-product-info-description-contener")),
  ]));
  const title = content(document.querySelector("h1"));
  if (!title || !sections.size) throw new Error("Présentation de la fiche Willy inattendue.");
  return {
    nom: title,
    description: sections.get("description") || null,
    composition: sections.get("composition") || sections.get("ingredients") || null,
    allergenes: sections.get("allergenes") || null,
    codeBarres: publishedGtin(document),
  };
}

async function productDetails(input, recentOffers, formatId) {
  const fiches = await Promise.all(input.ids.map(async id => {
    try {
      const offer = getRecentOffer(recentOffers, id);
      return { id: formatId(offer.id, offer.key), url: offer.url, ...await readProduct(offer) };
    } catch (error) {
      return { id, erreur: error.message };
    }
  }));
  return { fiches };
}

async function comparePrices(input, recentOffers, address) {
  const hasBatch = input.ids !== undefined || input.codesBarres !== undefined;
  if (hasBatch && (input.id || input.codeBarres || input.prixOffreCentimes !== undefined)) {
    throw new Error("Utilise les champs au singulier ou les listes.");
  }
  if (!hasBatch && (Boolean(input.id) === Boolean(input.codeBarres) ||
      (input.id && input.prixOffreCentimes !== undefined))) {
    throw new Error("Indique un identifiant d’offre ou un code-barres avec éventuellement son prix.");
  }
  const compare = createComparator(input, address);

  async function byId(id) {
    const offer = getRecentOffer(recentOffers, id);
    const product = await readProduct(offer);
    const details = { offre: offer.url, ...(input.inclureFiches ? { fiche: product } : {}) };
    if (!product.codeBarres) {
      return {
        ...details, codeBarres: null, comparaisons: [],
        motif: product.motifCodeBarres ?? "Code-barres produit indisponible.",
      };
    }
    return { ...details, ...await compare(product.codeBarres, offer.price) };
  }

  function byCode(codeBarres, prixOffreCentimes) {
    if (!isGtin(codeBarres)) throw new Error("Le code-barres GTIN ne passe pas la validation.");
    return compare(codeBarres, prixOffreCentimes);
  }

  if (!hasBatch) return input.id ? byId(input.id) : byCode(input.codeBarres, input.prixOffreCentimes);
  const items = [
    ...[...new Set(input.ids ?? [])].map(id => ({ id })),
    ...[...new Set(input.codesBarres ?? [])].map(codeBarres => ({ codeBarres })),
  ];
  if (items.length > 6) throw new Error("Indique au plus six offres ou codes-barres à comparer.");
  const resultats = await Promise.all(items.map(async item => {
    try {
      const result = await (item.id ? byId(item.id) : byCode(item.codeBarres));
      return { ...item, ...result };
    } catch (error) {
      return { ...item, erreur: error.message };
    }
  }));
  return { devise: "EUR", resultats };
}

async function readCart(key) {
  const cart = await (await fetchPage(shops[key], "/cart.js")).json();
  if (cart.currency !== "EUR" || !Array.isArray(cart.items) || !Number.isSafeInteger(cart.total_price)) {
    throw new Error(`Format du panier ${shops[key].nom} inattendu.`);
  }
  return cart;
}

async function summarize(key, cart, rates, formatId, address) {
  const quote = cart.items.length && address ? await homeQuote(key, address).catch(() => undefined) : undefined;
  return {
    url: shops[key].origin + shops[key].panier,
    boutique: shops[key].nom,
    devise: "EUR",
    articles: cart.items.map(item => ({
      id: formatId(item.variant_id, key),
      nom: item.product_title,
      quantite: item.quantity,
      totalCentimes: item.final_line_price,
    })),
    sousTotalCentimes: cart.total_price,
    livraison: cart.items.length ? delivery(key, rates, cart.total_price, address, quote) : null,
  };
}

async function addToCart(input, recentOffers, formatId, address) {
  if (!address) throw new Error("Enregistre une adresse de livraison dans la page Miam avant de préparer le panier.");
  const wanted = new Map();
  const sources = new Map();
  const key = getRecentOffer(recentOffers, input.articles[0].id).key;
  if (input.boutique && input.boutique !== key) throw new Error("Les articles doivent appartenir à la boutique indiquée.");
  for (const { id, quantite, prixMaxUnitaireCentimes } of input.articles) {
    const observed = getRecentOffer(recentOffers, id);
    if (observed.key !== key) throw new Error("Prépare un panier par boutique.");
    const lecture = observed.lecture;
    const source = `${lecture.categorie}:${lecture.page}`;
    if (wanted.has(observed.id)) throw new Error("Indique chaque article une seule fois.");
    wanted.set(observed.id, { quantite, prixMaxUnitaireCentimes, source });
    sources.set(source, lecture);
  }

  const shop = shops[key];
  if (!shop.panierMiam) {
    const conditions = shop.adhesionRequise ? " (adhésion requise)" : "";
    throw new Error(`Prépare ce panier sur ${shop.origin + shop.panier}${conditions}.`);
  }
  const [before, rates, listings] = await Promise.all([
    readCart(key),
    shippingRates(key),
    Promise.all([...sources].map(async ([source, lecture]) =>
      [source, await catalog(key, lecture.categorie, lecture.page, lecture.path)])),
  ]);
  const live = new Map(listings.map(([key, offers]) => [key, new Map(offers.map(offer => [offer.id, offer]))]));
  const quantities = cart => cart.items.reduce((map, item) => {
    const id = String(item.variant_id);
    map.set(id, (map.get(id) ?? 0) + item.quantity);
    return map;
  }, new Map());
  const previous = quantities(before);
  let subtotal = before.total_price;
  const items = [...wanted].map(([id, { quantite, prixMaxUnitaireCentimes, source }]) => {
    const offer = live.get(source).get(id);
    if (!offer || (offer.stock !== null && offer.stock < (previous.get(id) ?? 0) + quantite)) {
      throw new Error(`Quantité indisponible pour l’offre ${id}.`);
    }
    if (offer.price > prixMaxUnitaireCentimes) throw new Error(`Prix maximum dépassé pour ${offer.title}.`);
    subtotal += offer.price * quantite;
    return { id, quantity: quantite };
  });
  if (delivery(key, rates, subtotal, address).totalEstimeCentimes > input.budgetTotalCentimes) {
    throw new Error("Le panier entier dépasse le budget estimé, livraison comprise.");
  }

  let writeError = null;
  try {
    const response = await fetchPage(shop, "/cart/add.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    await response.text();
  } catch (error) {
    writeError = error.message;
  }

  let after;
  try {
    after = await readCart(key);
  } catch {
    return { etat: "indetermine", avis: "Ouvre le panier pour vérifier son contenu avant tout nouvel ajout.", url: shop.origin + shop.panier };
  }
  const current = quantities(after);
  const cart = await summarize(key, after, rates, formatId, address);
  const totalEstime = cart.livraison?.totalEstimeCentimes ?? null;
  const added = items.map(({ id, quantity }) => ({
    id: formatId(id, key), quantiteDemandee: quantity, variationPanier: (current.get(id) ?? 0) - (previous.get(id) ?? 0),
  }));
  return {
    etat: !writeError && added.every(item => item.variationPanier === item.quantiteDemandee)
      ? "ajout_confirme" : "a_verifier",
    ajout: added,
    ...(writeError ? { erreurMarchand: writeError } : {}),
    budgetDepasse: totalEstime === null ? null : totalEstime > input.budgetTotalCentimes,
    panier: cart,
  };
}

export function createOperations() {
  const recentOffers = new Map();
  const formatId = opaque => (id, key) => opaque || key !== "willy" ? offerId(id, key) : String(id);
  return {
    lister_boutiques: (_input, _opaque, address) => ({ boutiques: Object.keys(shops).map(key => shopInfo(key, address)) }),
    comparer_prix: (input, _opaque, address) => comparePrices(input, recentOffers, address),
    lister_rayons: listDepartments,
    chercher_offres: (input, opaque, address) => search(input, recentOffers, formatId(opaque), address),
    lister_packs: (input, opaque, address) => search(input, recentOffers, formatId(opaque), address, true),
    consulter_fiches: (input, opaque) => productDetails(input, recentOffers, formatId(opaque)),
    lire_panier: async (input, opaque, address) => {
      const key = input.boutique ?? "willy";
      const shop = shops[key];
      if (!shop.panierMiam) throw new Error(`Ouvre le panier sur ${shop.origin + shop.panier}.`);
      const [cart, rates] = await Promise.all([readCart(key), shippingRates(key).catch(() => null)]);
      return summarize(key, cart, rates, formatId(opaque), address);
    },
    preparer_panier: (input, opaque, address) => addToCart(input, recentOffers, formatId(opaque), address),
  };
}
