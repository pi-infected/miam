import { content, pageContent, shops } from "./shops.js";

const selectors = {
  fourche: "#default-header nav a[href]",
  mas: "header.header-main a[href]",
  saisons: "header nav a[href], header a[href^='/collections/']",
  roger: "#header a[href]",
  vegan: "#header a[href]",
  candy: "header nav a[href]",
};

function departmentPath(key, link) {
  const href = link?.getAttribute("href");
  if (!href) return null;
  const shop = shops[key];
  let url;
  try {
    url = new URL(href, shop.origin);
  } catch {
    return null;
  }
  if (url.origin !== shop.origin) return null;
  const path = url.pathname.replace(/\/$/, "");
  const pattern = key === "roger" ? /^\/\d+-[\w-]+$/
    : key === "vegan" ? /^(?:\/[a-z0-9][a-z0-9-]*-\d+)+$/
      : /^\/collections\/[\w-]+$/;
  return pattern.test(path) ? path : null;
}

export async function nativeDepartments(key) {
  const shop = shops[key];
  const document = await pageContent(shop, shop.catalogue);
  const links = document.querySelectorAll(selectors[key]);
  const main = { id: "anti-gaspi", nom: "Anti-gaspi", path: shop.catalogue, antiGaspi: true };
  const departments = new Map([[shop.catalogue, main]]);
  for (const link of links) {
    const path = departmentPath(key, link);
    const nom = content(link);
    if (!path || !nom || departments.has(path)) continue;
    const container = link.closest("li")?.parentElement?.closest("li");
    const parentPath = key === "vegan" && path.split("/").length > 2
      ? path.slice(0, path.lastIndexOf("/"))
      : departmentPath(key, container?.querySelector("a[href]"));
    departments.set(path, {
      id: path.split("/").at(-1), nom, path, parentPath,
      antiGaspi: /(?:^|[\/-])anti-?gaspi(?:[\/-]|$)/i.test(path),
    });
  }
  if (departments.size === 1) throw new Error(`Menu des rayons ${shop.nom} introuvable.`);
  return [...departments.values()].map(({ parentPath, ...department }) => {
    const parent = parentPath !== department.path ? departments.get(parentPath)?.id : null;
    return parent ? { ...department, parent } : department;
  });
}
