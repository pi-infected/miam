import { createOperations } from "./willy.js";

const bridge = "http://127.0.0.1:32147";
const browser = crypto.randomUUID();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let token;
let running = false;
let lastStatus;
let receivedPairing = false;

function report(status) {
  if (status === lastStatus) return;
  lastStatus = status;
  void chrome.runtime.sendMessage({ type: "bridge-status", status }).catch(() => {});
}

function call(path, code, body, timeout) {
  return fetch(bridge + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
    body: JSON.stringify({ browser, ...body }),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
}

async function runSession(code) {
  const operations = createOperations();
  let connected = false;
  while (token === code) {
    try {
      const started = Date.now();
      const response = await call("/jobs/next", code, { wait: connected }, 13_000);
      if (response.status === 401) {
        if (token === code) report("rejected");
        await pause(2500);
        continue;
      }
      if (!response.ok) throw new Error("Agent indisponible");
      if (token === code) report("connected");
      connected = true;
      if (response.status === 200) {
        const job = await response.json();
        let result;
        try {
          if (token !== code) throw new Error("Miam a été dissocié avant le traitement.");
          if (!Object.hasOwn(operations, job.operation)) throw new Error("Opération inconnue.");
          const { address } = await chrome.runtime.sendMessage({ type: "get-address" });
          result = { value: await operations[job.operation](job.input, job.opaqueOfferIds, address) };
        } catch (error) {
          result = { error: error.message };
        }
        await call("/jobs/result", code, { id: job.id, ...result }, 6000);
      } else if (Date.now() - started < 500) {
        await pause(600);
      }
    } catch {
      connected = false;
      if (token === code) report("waiting");
      await pause(1000);
    }
  }
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (token) {
      lastStatus = undefined;
      await runSession(token);
    }
  } finally {
    running = false;
  }
}

chrome.runtime.onMessage.addListener(message => {
  if (message.target === "offscreen" && message.type === "pairing") {
    receivedPairing = true;
    token = message.token;
    void run();
  }
});

const pairing = await chrome.runtime.sendMessage({ type: "get-pairing" });
if (!receivedPairing) token = pairing.token;
void run();
