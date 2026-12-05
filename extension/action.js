import { normalizeAddress } from "./address.js";

chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("miam.html");
  const [existing] = await chrome.runtime.getContexts({
    contextTypes: ["TAB"],
    documentUrls: [url],
  });
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
});

const offscreenUrl = chrome.runtime.getURL("offscreen.html");
let creating;

async function startBackground() {
  const { token } = await chrome.storage.local.get("token");
  if (!token) return;
  creating ??= (async () => {
    const [existing] = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [offscreenUrl],
    });
    if (existing) return;
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["DOM_PARSER"],
      justification: "Lire les catalogues marchands et relayer les outils Miam en arrière-plan.",
    });
  })().finally(() => { creating = undefined; });
  await creating;
}

function wakeBackground() {
  void startBackground().catch(() => chrome.storage.session.set({ bridgeStatus: "failed" }));
}

chrome.runtime.onStartup.addListener(wakeBackground);
chrome.runtime.onInstalled.addListener(wakeBackground);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.token) return;
  void chrome.storage.session.set({ bridgeStatus: "waiting" });
  void chrome.runtime.sendMessage({
    target: "offscreen",
    type: "pairing",
    token: changes.token.newValue,
  }).catch(() => {});
  wakeBackground();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url === offscreenUrl) {
    if (message.type === "get-pairing") {
      chrome.storage.local.get("token").then(reply, () => reply({}));
      return true;
    }
    if (message.type === "get-address") {
      chrome.storage.local.get("address").then(
        ({ address }) => reply({ address: normalizeAddress(address) }),
        () => reply({ address: null }),
      );
      return true;
    }
    if (message.type === "bridge-status") {
      void chrome.storage.session.set({ bridgeStatus: message.status });
    }
  }
  if (sender.url === chrome.runtime.getURL("miam.html") && message.type === "wake-background") {
    wakeBackground();
  }
});
