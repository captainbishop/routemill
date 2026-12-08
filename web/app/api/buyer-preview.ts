import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const maxRequestBytes = 49152;
const noStore = { "Cache-Control": "no-store" };
const document = "Project: Nightwatch\nRelease: 2.4\nOwner: Platform";
export const publicExampleWork = { capability: "data.extract.json" as const, document };
const example = {
  outcome: "Extract the project, release, and owner into JSON.\n" + document,
  work: publicExampleWork,
  maxFee: "2.00",
  minutes: 4,
  dailyLimit: 3,
  rule: "Project, release, and owner must match the source exactly.",
};
const intentId = /^0x[a-f0-9]{64}$/;
const judgeSessionId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const unavailable = () => Response.json({ error: "Routemill couldn’t reach the live agent pool. Try again shortly." },
  { status: 503, headers: noStore });
const exampleUnavailable = () => Response.json({ error: "This shared example is unavailable." }, { status: 404, headers: noStore });

function dailyExampleId(day: string, slot: number) {
  const key = "routemill-live-extraction-example:" + day + (slot ? ":judge:" + slot : "");
  const bytes = createHash("sha256").update(key).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function exampleProof(code: string, id: string, judge?: string) {
  const scope = judge ? "routemill-judge-result:" + judge + ":" : "routemill-example-result:";
  return createHmac("sha256", code).update(scope + id).digest();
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

export function createBuyerPreview(apiOrigin: string, siteOrigin: string, code: string | undefined, publicSpecHash?: string) {
  type UpstreamOptions = { method?: string; body?: string; headers?: Record<string, string> };
  function forward(request: Request, path: string, options: UpstreamOptions = {}, timeout = 7000) {
    return fetch(apiOrigin + path, {
      ...options, headers: { ...options.headers, Origin: siteOrigin, Authorization: "Bearer " + code },
      redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]),
    });
  }

  async function startExample(request: Request, access: string, body: string, judge?: string) {
    let input: unknown;
    try { input = JSON.parse(body); } catch { input = undefined; }
    let work = example.work;
    if (judge) {
      const source = input && typeof input === "object" && Object.keys(input).length === 1 &&
        "document" in input && typeof input.document === "string" ? input.document.trim() : "";
      // Include the browser's run reference in the work commitment so another judge can't claim the same request ID.
      const reference = createHmac("sha256", access).update("routemill-judge-work:" + judge).digest("hex");
      const document = source + "\nRun reference: " + reference;
      if (!source || document.length > 1500 || !document.isWellFormed()) {
        return Response.json({ error: "Use a short test document with Project, Release and Owner lines." }, { status: 400, headers: noStore });
      }
      work = { ...work, document };
    } else if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) {
      return Response.json({ error: "Run the shared extraction with its displayed example inputs." }, { status: 400, headers: noStore });
    }
    const day = new Date().toISOString().slice(0, 10);
    const catalogResponse = await forward(request, "/api/catalog");
    if (!catalogResponse.ok) return unavailable();
    const catalog = await catalogResponse.json();
    if (!xLayerTestnet(catalog) || catalog.tokenSymbol !== "dUSD" ||
      typeof catalog.sessionId !== "string" || !catalog.sessionId) return unavailable();
    // Keep the original shared slot first so old runs and concurrent retries keep their request IDs.
    const { maxFee, minutes } = example;
    const slots = judge ? example.dailyLimit : 1;
    for (let slot = 0; slot < slots; slot++) {
      const response = await forward(request, "/api/intents", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Workspace-Deployment": catalog.sessionId },
        body: JSON.stringify({ work, maxFee, minutes, selection: "balanced", requestId: dailyExampleId(day, slot) }),
      }, 24000);
      if (judge && response.status === 400) {
        return Response.json({ error: "Use exactly one nonempty Project, Release and Owner line." }, { status: 400, headers: noStore });
      }
      if (response.status === 409) {
        const conflict = await response.json().catch(() => undefined);
        if (typeof conflict?.error === "string" && conflict.error.startsWith("This confirmation was already used")) continue;
        return Response.json({ error: "The extraction can’t start right now. Check agent availability and try again." },
          { status: 409, headers: noStore });
      }
      if (response.status !== 202) return unavailable();
      const { id } = await response.json();
      if (typeof id !== "string" || !intentId.test(id)) return unavailable();
      return Response.json({ id, ticket: id + "." + exampleProof(access, id, judge).toString("hex") }, { status: 202, headers: noStore });
    }
    return Response.json({ error: "Today’s sponsored extractions are reserved. You can open a completed testnet run below.",
      code: "daily-run-reserved" }, { status: 409, headers: noStore });
  }

  async function openSettledExample(request: Request, access: string) {
    if (!publicSpecHash) return exampleUnavailable();
    const [catalog, history] = await Promise.all([forward(request, "/api/catalog"), forward(request, "/api/jobs")]);
    if (!catalog.ok || !history.ok) return unavailable();
    const config = await catalog.json();
    if (!xLayerTestnet(config) || config.tokenSymbol !== "dUSD") return unavailable();
    const jobs: { id: string; capability: string; status: string; openedAt: number }[] = await history.json();
    const recent = jobs.filter((job) => job.capability === example.work.capability && job.status === "paid" && intentId.test(job.id))
      .sort((a, b) => b.openedAt - a.openedAt).slice(0, 8);
    const details = await Promise.all(recent.map(async ({ id }) => {
      const response = await forward(request, "/api/intents/" + id);
      return response.ok ? await response.json() : undefined;
    }));
    const saved = details.find((job, index) => job?.id === recent[index].id && job.status === "paid" &&
      job.specHash === publicSpecHash && job.policyEvaluated === true && intentId.test(job.settlement?.transaction ?? ""));
    if (!saved) return exampleUnavailable();
    const { id } = saved;
    return Response.json({ id, ticket: id + "." + exampleProof(access, id).toString("hex") }, { headers: noStore });
  }

  async function readExample(request: Request, access: string, judge?: string) {
    const ticket = /^(0x[a-f0-9]{64})\.([a-f0-9]{64})$/.exec(request.headers.get("X-Routemill-Example") ?? "");
    if (!ticket || !timingSafeEqual(exampleProof(access, ticket[1], judge), Buffer.from(ticket[2], "hex"))) return exampleUnavailable();
    const response = await forward(request, "/api/intents/" + ticket[1]);
    if (response.status === 404) return exampleUnavailable();
    if (!response.ok) return unavailable();
    const { id, status, capability, specHash, selection, weights, maxFee, deadline, activities, openedAt,
      responses, selectionPending, bids, excludedBids, winner, award, funding, policyEvaluated, evidence,
      settlement, paymentRequired } = await response.json();
    if (id !== ticket[1] || capability !== example.work.capability) return exampleUnavailable();
    return Response.json({ id, status, capability, specHash, selection, weights, maxFee, deadline, activities, openedAt,
      responses, selectionPending, bids: bids.map(exampleBid), excludedBids, winner: winner && exampleBid(winner), award, funding, policyEvaluated, evidence,
      settlement, paymentRequired, publicExample: true, ...(judge ? { judgeRun: true } : {}) }, { headers: noStore });
  }

  return {
    async fetch(request: Request) {
      const url = new URL(request.url);
      if (url.pathname !== "/api/preview") {
        return Response.json({ error: "Page unavailable." }, { status: 404, headers: noStore });
      }
      const origin = request.headers.get("Origin");
      const judgeAccess = url.searchParams.get("judge") === "1";
      const judge = judgeAccess ? request.headers.get("X-Routemill-Judge") ?? "" : undefined;
      const exampleAction = url.searchParams.get("example");
      const exampleRun = judgeAccess || exampleAction === "1";
      const settled = !judgeAccess && exampleAction === "settled";
      if (origin !== siteOrigin && (origin || (exampleRun && request.method === "POST"))) {
        return Response.json({ error: "Open the published workspace." }, { status: 403, headers: noStore });
      }
      if (judgeAccess && !judgeSessionId.test(judge ?? "")) {
        return Response.json({ error: "Open the judge workspace again." }, { status: 403, headers: noStore });
      }
      const routing = request.method === "POST";
      if (request.method !== "GET" && (!routing || settled)) {
        return Response.json({ error: "Method unavailable." }, { status: 405, headers: { ...noStore, Allow: settled ? "GET" : "GET, POST" } });
      }
      if (!code) return unavailable();
      try {
        if (settled) return await openSettledExample(request, code);
        if (exampleRun && !routing) return await readExample(request, code, judge);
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
          if (exampleRun) return await startExample(request, code, body, judge);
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
