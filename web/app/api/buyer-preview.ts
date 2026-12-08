import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const maxRequestBytes = 49152;
const noStore = { "Cache-Control": "no-store" };
const document = "Project: Nightwatch\nRelease: 2.4\nOwner: Platform";
const example = {
  outcome: "Extract the project, release, and owner into JSON.\n" + document,
  work: { capability: "data.extract.json", document },
  maxFee: "2.00",
  minutes: 4,
  rule: "Project, release, and owner must match the source exactly.",
};
const intentId = /^0x[a-f0-9]{64}$/;
const unavailable = () => Response.json({ error: "Routemill couldn’t reach the live agent pool. Try again shortly." },
  { status: 503, headers: noStore });
const exampleUnavailable = () => Response.json({ error: "This shared example is unavailable." }, { status: 404, headers: noStore });

function dailyExampleId() {
  const day = new Date().toISOString().slice(0, 10);
  const bytes = createHash("sha256").update("routemill-live-extraction-example:" + day).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function exampleProof(code: string, id: string) {
  return createHmac("sha256", code).update("routemill-example-result:" + id).digest();
}

function exampleBid({ name, solver, fee, etaSeconds, score }: Record<string, unknown>) {
  return { name, solver, fee, etaSeconds, score };
}

function xLayerTestnet(data: { testFixtures?: unknown; chainId?: unknown; processorSource?: unknown }) {
  return data.testFixtures === false && data.chainId === 1952 && data.processorSource === "xlayer-testnet";
}

async function readPreviewBody(request: Request) {
  if (Number(request.headers.get("Content-Length")) > maxRequestBytes) return;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes).toString("utf8");
      bytes += value.byteLength;
      if (bytes > maxRequestBytes) {
        void reader.cancel().catch(() => {});
        return;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function createBuyerPreview(apiOrigin: string, siteOrigin: string, code: string | undefined) {
  type UpstreamOptions = { method?: string; body?: string; headers?: Record<string, string> };
  function forward(request: Request, path: string, options: UpstreamOptions = {}, timeout = 7000) {
    return fetch(apiOrigin + path, {
      ...options, headers: { ...options.headers, Origin: siteOrigin, Authorization: "Bearer " + code },
      redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]),
    });
  }

  async function startExample(request: Request, access: string, body: string) {
    let input: unknown;
    try { input = JSON.parse(body); } catch { input = undefined; }
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) {
      return Response.json({ error: "Run the shared extraction with its displayed example inputs." }, { status: 400, headers: noStore });
    }
    const requestId = dailyExampleId();
    const catalogResponse = await forward(request, "/api/catalog");
    if (!catalogResponse.ok) return unavailable();
    const catalog = await catalogResponse.json();
    if (!xLayerTestnet(catalog) || catalog.tokenSymbol !== "dUSD" ||
      typeof catalog.sessionId !== "string" || !catalog.sessionId) return unavailable();
    // The coordinator journals request IDs before funding, including concurrent retries and restarts.
    const { work, maxFee, minutes } = example;
    const response = await forward(request, "/api/intents", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workspace-Deployment": catalog.sessionId },
      body: JSON.stringify({ work, maxFee, minutes, selection: "balanced", requestId }),
    }, 24000);
    if (response.status === 409) {
      return Response.json({ error: "The example can’t start right now. Check agent availability and try again." },
        { status: 409, headers: noStore });
    }
    if (response.status !== 202) return unavailable();
    const { id } = await response.json();
    if (typeof id !== "string" || !intentId.test(id)) return unavailable();
    return Response.json({ id, ticket: id + "." + exampleProof(access, id).toString("hex") }, { status: 202, headers: noStore });
  }

  async function readExample(request: Request, access: string) {
    const ticket = /^(0x[a-f0-9]{64})\.([a-f0-9]{64})$/.exec(request.headers.get("X-Routemill-Example") ?? "");
    if (!ticket || !timingSafeEqual(exampleProof(access, ticket[1]), Buffer.from(ticket[2], "hex"))) return exampleUnavailable();
    const response = await forward(request, "/api/intents/" + ticket[1]);
    if (response.status === 404) return exampleUnavailable();
    if (!response.ok) return unavailable();
    const { id, status, capability, specHash, selection, weights, maxFee, deadline, activities, openedAt,
      responses, selectionPending, bids, excludedBids, winner, award, funding, policyEvaluated, evidence,
      settlement, paymentRequired } = await response.json();
    if (id !== ticket[1] || capability !== example.work.capability) return exampleUnavailable();
    return Response.json({ id, status, capability, specHash, selection, weights, maxFee, deadline, activities, openedAt,
      responses, selectionPending, bids: bids.map(exampleBid), excludedBids, winner: winner && exampleBid(winner), award, funding, policyEvaluated, evidence,
      settlement, paymentRequired, publicExample: true }, { headers: noStore });
  }

  return {
    async fetch(request: Request) {
      const url = new URL(request.url);
      if (url.pathname !== "/api/preview") {
        return Response.json({ error: "Page unavailable." }, { status: 404, headers: noStore });
      }
      const origin = request.headers.get("Origin");
      const sharedExample = url.searchParams.get("example") === "1";
      if (origin !== siteOrigin && (origin || (sharedExample && request.method === "POST"))) {
        return Response.json({ error: "Open the published workspace." }, { status: 403, headers: noStore });
      }
      const routing = request.method === "POST";
      if (request.method !== "GET" && !routing) {
        return Response.json({ error: "Method unavailable." }, { status: 405, headers: { ...noStore, Allow: "GET, POST" } });
      }
      if (!code) return unavailable();
      try {
        if (sharedExample && !routing) return await readExample(request, code);
        let body: string | undefined;
        const headers: Record<string, string> = {};
        if (routing) {
          if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
            return Response.json({ error: "Send JSON to review a request." }, { status: 400, headers: noStore });
          }
          body = await readPreviewBody(request);
          if (body === undefined) {
            return Response.json({ error: "Request is too large." }, { status: 413, headers: noStore });
          }
          if (sharedExample) return await startExample(request, code, body);
          headers["Content-Type"] = "application/json";
        }
        const path = routing ? "/api/route" : "/api/catalog";
        const upstream = await forward(request, path, { method: request.method, headers, body });
        if (routing && upstream.status === 400) {
          return Response.json({ error: "Enter a request of up to 5,500 characters." }, { status: 400, headers: noStore });
        }
        if (!upstream.ok) return unavailable();
        const data = await upstream.json();
        if (routing) return Response.json(data, { headers: noStore });
        const { testFixtures, chainId, processorSource, escrow, tokenSymbol, eligible, processor,
          circuitId, gates, netlistHash, availability, categories, catalog } = data;
        if (!xLayerTestnet(data)) return unavailable();
        return Response.json({ testFixtures, chainId, processorSource, escrow, tokenSymbol, eligible, processor,
          circuitId, gates, netlistHash, availability, categories, catalog, example }, { headers: noStore });
      } catch {
        return unavailable();
      }
    },
  };
}
