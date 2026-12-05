export function normalizeAddress(value) {
  const { rue, codePostal, ville } = value ?? {};
  if ([rue, codePostal, ville].some(field => typeof field !== "string")) return null;
  const address = { rue: rue.trim(), codePostal: codePostal.trim(), ville: ville.trim() };
  if (!address.rue || address.rue.length > 120 || !/^\d{5}$/.test(address.codePostal) ||
      !address.ville || address.ville.length > 100) return null;
  return address;
}

export function deliveryDestination(address) {
  return { ville: address?.ville ?? null, codePostal: address?.codePostal ?? null, mode: "domicile" };
}
