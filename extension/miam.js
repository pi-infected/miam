import { normalizeAddress } from "./address.js";

const status = document.querySelector("#status");
const help = document.querySelector("#help");
const form = document.querySelector("#pairing");
const field = document.querySelector("#token");
const disconnect = document.querySelector("#disconnect");
const addressForm = document.querySelector("#address-form");
const addressStatus = document.querySelector("#address-status");
const forgetAddress = document.querySelector("#forget-address");
const locationLabel = document.querySelector("#location");

const states = {
  unpaired: ["Extension à associer", "Affiche le code avec « node miam.mjs associer » dans le dossier Miam."],
  waiting: ["En attente de l’agent IA", "Démarre ton agent IA avec le serveur MCP Miam. Cette page peut être fermée."],
  connected: ["Agent connecté", "Miam fonctionne en arrière-plan tant que Chrome est ouvert."],
  rejected: ["Code refusé", "Dissocie Miam puis saisis le code d’association actuel."],
  failed: ["Connexion indisponible", "Recharge Miam depuis le menu des extensions Chrome."],
};

async function update() {
  const [{ token }, { bridgeStatus }] = await Promise.all([
    chrome.storage.local.get("token"),
    chrome.storage.session.get("bridgeStatus"),
  ]);
  const state = token && Object.hasOwn(states, bridgeStatus) ? bridgeStatus : token ? "waiting" : "unpaired";
  const [label, instructions] = states[state];
  status.dataset.state = state;
  status.textContent = label;
  help.textContent = instructions;
  form.hidden = Boolean(token);
  disconnect.hidden = !token;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const token = field.value;
  field.value = "";
  await chrome.storage.local.set({ token });
});

disconnect.addEventListener("click", async () => {
  await chrome.storage.local.remove("token");
});

function showAddress(address) {
  for (const name of ["rue", "codePostal", "ville"]) {
    addressForm.elements.namedItem(name).value = address?.[name] ?? "";
  }
  locationLabel.textContent = address ? `${address.ville} · ${address.codePostal}` : "Adresse à renseigner";
  forgetAddress.hidden = !address;
}

addressForm.addEventListener("submit", async event => {
  event.preventDefault();
  const address = normalizeAddress(Object.fromEntries(new FormData(addressForm)));
  if (!address) {
    addressStatus.textContent = "Renseigne une rue, une ville et un code postal français à cinq chiffres.";
    return;
  }
  await chrome.storage.local.set({ address });
  showAddress(address);
  addressStatus.textContent = "Adresse enregistrée dans ce profil Chrome.";
});

forgetAddress.addEventListener("click", async () => {
  await chrome.storage.local.remove("address");
  showAddress(null);
  addressStatus.textContent = "Adresse effacée.";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === "local" && changes.token) || (area === "session" && changes.bridgeStatus)) void update();
  if (area === "local" && changes.address) showAddress(normalizeAddress(changes.address.newValue));
});

const [{ address }] = await Promise.all([chrome.storage.local.get("address"), update()]);
showAddress(normalizeAddress(address));
void chrome.runtime.sendMessage({ type: "wake-background" }).catch(() => {});
