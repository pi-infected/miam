import { parseMerchantHtml } from "./merchant-html.js";
import { deliveryDestination } from "./address.js";

export const shops = {
  willy: {
    nom: "Willy anti-gaspi",
    origin: "https://willyantigaspi.fr",
    tarifs: "/pages/livraison",
    panier: "/cart",
    panierMiam: true,
  },
  fourche: {
    nom: "La Fourche",
    origin: "https://lafourche.fr",
    tarifs: "/lp/livraison",
    catalogue: "/collections/anti-gaspi-1",
    panier: "/cart",
    panierMiam: false,
    minimumCommandeCentimes: 4900,
    adhesionRequise: true,
  },
  mas: {
    nom: "My American Shop",
    origin: "https://www.myamericanshop.com",
    tarifs: "/pages/faq",
    catalogue: "/collections/ddm",
    panier: "/cart",
    panierMiam: true,
    fraisDomicileCentimes: 799,
  },
  saisons: {
    nom: "Les Saisons",
    origin: "https://lessaisons.shop",
    tarifs: "/pages/livraison",
    catalogue: "/collections/anti-gaspi",
    panier: "/cart",
    panierMiam: true,
    baremeDomicile: [{ from: 0, fee: 1200 }, { from: 6000, fee: 800 }, { from: 15000, fee: 0 }],
  },
  roger: {
    nom: "Roger de Lille",
    origin: "https://rogerdelille.com",
    tarifs: "/content/1-livraison",
    catalogue: "/188-anti-gaspi",
    panier: "/panier?action=show",
    panierMiam: false,
  },
  vegan: {
    nom: "Official Vegan Shop",
    origin: "https://www.officialveganshop.com",
    tarifs: "/content/1-livraison",
    catalogue: "/promotions-986/anti-gaspi-1056",
    panier: "/panier?action=show",
    panierMiam: false,
    fraisDomicileMinimumCentimes: 790,
  },
  candy: {
    nom: "Candy Douceur",
    origin: "https://candydouceur.fr",
    tarifs: "/policies/shipping-policy",
    catalogue: "/collections/anti-gaspi",
    panier: "/cart",
    panierMiam: false,
  },
};

export function shopInfo(key, address) {
  const shop = shops[key];
  return {
    id: key,
    nom: shop.nom,
    catalogueMiam: true,
    panierMiam: shop.panierMiam,
    urlPanier: shop.origin + shop.panier,
    livraison: {
      ...deliveryDestination(address),
      tarifs: shop.origin + shop.tarifs,
      fraisEstimesCentimes: shop.fraisDomicileCentimes ?? null,
      ...(shop.fraisDomicileMinimumCentimes !== undefined
        ? { fraisAPartirDeCentimes: shop.fraisDomicileMinimumCentimes } : {}),
      minimumCommandeCentimes: shop.minimumCommandeCentimes ?? null,
      adhesionRequise: shop.adhesionRequise ?? false,
    },
  };
}

export async function fetchPage(shop, path, options = {}) {
  const response = await fetch(shop.origin + path, {
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(9000),
    ...options,
  });
  if (!response.ok) throw new Error(`${shop.nom} répond HTTP ${response.status} (${path.split("?")[0]}).`);
  return response;
}

export async function pageContent(shop, path) {
  return parseMerchantHtml(await (await fetchPage(shop, path)).text());
}

export function cents(value) {
  const price = (value ?? "").trim().replace(/\s*EUR$/i, "").replace(/[\s€]/g, "");
  const match = /^(\d+)(?:[,.](\d{2}))?$/.exec(price);
  const number = match ? Number(match[1]) * 100 + Number(match[2] ?? 0) : NaN;
  return Number.isSafeInteger(number) ? number : null;
}

export function normalize(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll("œ", "oe");
}

export function content(node) {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function nextProps(document) {
  return JSON.parse(document.querySelector("#__NEXT_DATA__")?.textContent ?? "{}").props?.pageProps;
}

function productOffer(shop, id, title, path, price, reference, unitPrice = null) {
  if (!/^\d+$/.test(id) || !title || !path || !Number.isSafeInteger(price) || price < 1) return [];
  const amountSaved = reference > price ? reference - price : 0;
  return [{
    id: String(id), title, price, reference: amountSaved ? reference : null, amountSaved,
    discountPercent: amountSaved ? Math.round(amountSaved * 100 / reference) : null,
    unitPrice, bestBefore: null, stock: null, url: shop.origin + path,
  }];
}

function shopifyCatalog(document, key) {
  const horizon = key === "saisons" || key === "candy";
  const selector = horizon ? "main .product-grid__item product-card" : "main .collection-product-item [data-product-card-wrapper]";
  return [...document.querySelectorAll(selector)].flatMap(card => {
    const form = card.querySelector('form[action="/cart/add"]');
    const button = form?.querySelector('button[type="submit"]');
    if (!button || button.disabled) return [];
    const link = card.querySelector(horizon ? "a.product-card__link" : "a.product-media");
    const handle = /\/products\/([\w-]+)(?:\?|$)/.exec(link?.getAttribute("href"))?.[1];
    const id = form.querySelector('input[name="id"]')?.value;
    const title = content(horizon ? link : card.querySelector(".product-title"));
    const price = cents(content(card.querySelector(horizon ? ".price" : ".product-price > .body-font:not(.compare-price)")));
    const reference = cents(content(card.querySelector(horizon ? ".compare-at-price" : ".compare-price")));
    const path = handle ? `/products/${handle}?variant=${id}` : null;
    return productOffer(shops[key], id, title, path, price, reference);
  });
}

function prestashopCatalog(document, key) {
  const shop = shops[key];
  const vegan = key === "vegan";
  const catalog = document.querySelector("#js-product-list");
  if (!catalog) throw new Error(`Catalogue anti-gaspi ${shop.nom} indisponible.`);
  return [...catalog.querySelectorAll(".js-product-miniature")].flatMap(card => {
    const control = card.querySelector(vegan ? "a.ajouter-au-panier" : "button.add-to-cart");
    if (!control || control.hasAttribute("disabled") || control.classList.contains("disabled")) return [];
    const id = vegan ? card.dataset.idProduct : card.querySelector('input[name="id_product"]')?.value;
    const href = card.querySelector("a.product-thumbnail")?.getAttribute("href");
    const path = href?.startsWith(shop.origin + "/") ? href.slice(shop.origin.length) : href;
    const productPath = vegan ? /^\/[\w-]+-\d+\.html$/ : /^\/[\w-]+\/\d+-[\w-]+\.html$/;
    if (!productPath.test(path)) return [];
    const title = content(card.querySelector(".product-title"));
    const price = cents(content(card.querySelector(vegan ? ".current-price" : ".product-price-and-shipping .price")));
    const reference = cents(content(card.querySelector(".regular-price")));
    return productOffer(shop, id, title, path, price, reference);
  });
}

export async function otherCatalog(key, page, path = shops[key].catalogue) {
  const shop = shops[key];
  const document = await pageContent(shop, path + (page > 1 ? `?page=${page}` : ""));
  if (key === "fourche") {
    const results = nextProps(document)?.searchServerState?.initialResults ?? {};
    const listing = Object.values(results).flatMap(entry => entry.results ?? [])
      .find(entry => Array.isArray(entry.hits));
    if (!listing) throw new Error("Catalogue anti-gaspi La Fourche indisponible.");
    if (listing.page !== page - 1) return [];
    return listing.hits.flatMap(hit => {
      if (!hit.inventory_available || !hit.values?.includes("Anti-gaspi")) return [];
      const finance = hit.meta?.finance;
      const unit = finance?.unit_price && finance.unit_of_measurement
        ? `${finance.unit_price} €/${finance.unit_of_measurement}` : null;
      const path = typeof hit.handle === "string" && /^[\w-]+$/.test(hit.handle) ? "/products/" + hit.handle : null;
      return productOffer(shop, hit.id, `${hit.vendor ?? ""} ${hit.title ?? ""}`.trim(), path,
        Math.round(hit.price * 100), Math.round(hit.compare_at_price * 100), unit);
    });
  }

  if (key === "roger" || key === "vegan") return prestashopCatalog(document, key);
  if (!document.querySelector("main")) throw new Error(`Catalogue ${shop.nom} indisponible.`);
  return shopifyCatalog(document, key);
}

export function isGtin(code) {
  if (typeof code !== "string" || !/^(?:\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].reverse().map(Number);
  return digits.reduce((sum, digit, index) => sum + digit * (index % 2 ? 3 : 1), 0) % 10 === 0;
}

export function publishedGtin(document) {
  const products = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(script => {
    try {
      const data = JSON.parse(script.textContent);
      return Array.isArray(data) ? data : data?.["@graph"] ?? [data];
    } catch {
      return [];
    }
  }).filter(item => item?.["@type"] === "Product");
  const codes = new Set(products.flatMap(product => [
    product.gtin, product.gtin8, product.gtin12, product.gtin13, product.gtin14,
  ]).map(String).filter(isGtin));
  return codes.size === 1 ? [...codes][0] : null;
}

export function otherProductDetails(key, document, handle, variantId) {
  if (key === "fourche") {
    const product = nextProps(document)?.product;
    if (product?.handle !== handle) throw new Error("Fiche La Fourche inattendue.");
    return {
      nom: product.title,
      codeBarres: isGtin(product.barcode) ? product.barcode : null,
      description: document.querySelector('meta[name="description"]')?.getAttribute("content") || null,
    };
  }
  const title = content(document.querySelector("main h1, #main h1, h1")) ||
    document.querySelector('meta[property="og:title"]')?.getAttribute("content")?.trim();
  if (!title) throw new Error(`Fiche ${shops[key].nom} inattendue.`);
  const description = document.querySelector('meta[name="description"]')?.getAttribute("content") || null;
  if (key === "vegan" && /^(?:lot|pack)\b/i.test(title)) {
    // This retailer can publish the individual item's GTIN on its own bundle page.
    return {
      nom: title, description, codeBarres: null,
      motifCodeBarres: "Le format du lot ne peut pas être vérifié avec le code-barres publié.",
    };
  }
  if (key !== "mas") return { nom: title, description, codeBarres: publishedGtin(document) };
  const product = JSON.parse(document.querySelector("#mwsApoProduct")?.textContent ?? "{}");
  const variants = product.variants ?? [];
  const variant = variants.find(item => String(item.id) === variantId);
  const explicitCode = variant?.barcode;
  const baseCode = /^(\d+)-\d{4}$/.exec(explicitCode ?? "")?.[1];
  // The retailer appends the batch month to the usual barcode on some anti-waste variants.
  const dateVariant = /anti.gaspi|\bddm\b/i.test(variant?.name ?? "");
  const matchesRegularFormat = dateVariant && isGtin(baseCode) && variants.some(item => item.barcode === baseCode);
  return {
    nom: title,
    variante: variant?.name ?? null,
    description,
    codeBarres: isGtin(explicitCode) ? explicitCode : matchesRegularFormat ? baseCode : null,
  };
}
