import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const address = "127.0.0.1";

async function json(request) {
  const chunks = [];
  let size = 0;
  const limit = request.url === "/jobs/result" ? 1_048_576 : 128_000;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("Requête trop grande.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function reply(response, code, body) {
  response.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

export async function startBridge(token, port = 32147) {
  const authorization = Buffer.from(`Bearer ${token}`);
  let lastPoll = 0;
  const pending = new Map();
  let active = null;
  let waiting = null;

  function dispatch(browser, response) {
    active = pending.values().next().value;
    active.dispatch(browser);
    reply(response, 200, active.job);
  }

  function waitForJob(browser, response) {
    function clear() {
      waiting = null;
      clearTimeout(timeout);
      response.off("close", clear);
    }
    const timeout = setTimeout(() => {
      clear();
      lastPoll = Date.now();
      reply(response, 204);
    }, 10_000);
    waiting = { browser, response, clear };
    response.once("close", clear);
  }

  const server = createServer({ requestTimeout: 8000, headersTimeout: 5000 }, async (request, response) => {
    if (request.headers.host !== `${address}:${server.address()?.port}` || request.method !== "POST") {
      return reply(response, 404);
    }
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (supplied.length !== authorization.length || !timingSafeEqual(supplied, authorization)) {
      return reply(response, 401);
    }
    try {
      const data = await json(request);
      if (typeof data.browser !== "string") return reply(response, 400);
      if (request.url === "/jobs/next") {
        lastPoll = Date.now();
        if (!active && pending.size) return dispatch(data.browser, response);
        if (!active && !waiting && data.wait === true) return waitForJob(data.browser, response);
        return reply(response, 204);
      }
      if (request.url === "/jobs/result" && active && active.job.id === data.id && active.browser === data.browser) {
        const completed = active;
        completed.finish();
        if (typeof data.error === "string") completed.reject(new Error(data.error));
        else completed.resolve(data.value);
        return reply(response, 204);
      }
      return reply(response, 404);
    } catch {
      return reply(response, 400);
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, address, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  return {
    port: server.address().port,
    close() {
      if (waiting) {
        const { response, clear } = waiting;
        clear();
        reply(response, 204);
      }
      for (const entry of pending.values()) {
        entry.finish();
        entry.reject(new Error("Le serveur Miam s’est arrêté."));
      }
      server.close();
    },
    run(operation, input, signal) {
      signal?.throwIfAborted();
      if (pending.size >= 8) throw new Error("La file d’attente Miam est pleine.");
      const browserOnline = active || Date.now() - lastPoll <= 15_000;
      return new Promise((resolve, reject) => {
        const job = { id: randomUUID(), operation, input, opaqueOfferIds: true };
        const entry = { job, dispatch: markDispatched, finish, resolve, reject, browser: null };
        let timeout = setTimeout(expire, browserOnline ? 15_000 : 6_000);
        function markDispatched(browser) {
          entry.browser = browser;
          clearTimeout(timeout);
          timeout = setTimeout(expire, 42_000);
        }
        function expire() {
          finish();
          if (!entry.browser && Date.now() - lastPoll > 15_000) {
            reject(new Error("Miam est déconnecté. Vérifie que Chrome est ouvert et que l’extension est associée."));
            return;
          }
          reject(new Error(entry.browser && operation === "preparer_panier"
            ? "Réponse perdue. Lis le panier de la boutique avant toute nouvelle tentative."
            : "Le navigateur Miam n’a pas répondu à temps."));
        }
        function finish() {
          clearTimeout(timeout);
          signal?.removeEventListener("abort", cancelQueued);
          if (active === entry) active = null;
          pending.delete(job.id);
        }
        function cancelQueued() {
          if (entry.browser) return;
          finish();
          reject(signal.reason);
        }
        pending.set(job.id, entry);
        signal?.addEventListener("abort", cancelQueued, { once: true });
        if (waiting && !active) {
          const { browser, response, clear } = waiting;
          clear();
          dispatch(browser, response);
        }
      });
    },
  };
}
