import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createBuyerPreview } from "../web/app/api/buyer-preview.ts";

test("public visitors can plan against the live catalog without receiving workspace access", async (t) => {
  const site = "https://routemill.vercel.app";
  const code = "preview-test-code";
  const calls: string[] = [];
  const coordinator = createServer(async (request, response) => {
    calls.push(request.method + " " + request.url);
    assert.equal(request.headers.authorization, "Bearer " + code);
    assert.equal(request.headers.origin, site);
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/catalog") {
      response.end(JSON.stringify({
        testFixtures: false, chainId: 1952, processorSource: "xlayer-testnet",
        eligible: 1, availability: { "data.extract.json": 1 }, catalog: [], categories: [],
        sessionId: "buyer-signer", rpcUrl: "private-endpoint", jobs: ["private-job"],
      }));
      return;
    }
    let body = "";
    for await (const chunk of request) body += String(chunk);
    response.end(JSON.stringify({ status: "clarify", outcome: JSON.parse(body).outcome }));
  });
  await new Promise<void>((resolve) => coordinator.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => coordinator.close(() => resolve())));
  const address = coordinator.address();
  assert.ok(address && typeof address === "object");
  const preview = createBuyerPreview("http://127.0.0.1:" + address.port, site, code);
  const endpoint = site + "/api/preview";

  const catalogResponse = await preview.fetch(new Request(endpoint));
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.deepEqual(catalog.availability, { "data.extract.json": 1 });
  assert.equal(catalog.sessionId, undefined);
  assert.equal(catalog.jobs, undefined);
  assert.equal(catalog.rpcUrl, undefined);

  const result = await preview.fetch(new Request(endpoint + "?path=/api/intents", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer unrelated" },
    body: JSON.stringify({ outcome: "Extract the project, release and owner." }),
  }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).status, "clarify");
  assert.equal((await preview.fetch(new Request(site + "/api/jobs"))).status, 404);
  assert.equal((await preview.fetch(new Request(endpoint, { method: "DELETE" }))).status, 405);
  assert.equal((await preview.fetch(new Request(endpoint, { headers: { Origin: "https://example.org" } }))).status, 403);
  const large = await preview.fetch(new Request(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "x".repeat(49153),
  }));
  assert.equal(large.status, 413);
  assert.deepEqual(calls, ["GET /api/catalog", "POST /api/route"]);
});

test("the public example reserves one fixed job and exposes only its receipt and progress", async (t) => {
  const site = "https://routemill.vercel.app";
  const jobId = "0x" + "a".repeat(64);
  const opened: Record<string, unknown>[] = [];
  const inspected: string[] = [];
  const coordinator = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    assert.equal(request.headers.authorization, "Bearer example-test-code");
    if (request.url === "/api/catalog") {
      response.end(JSON.stringify({
        testFixtures: false, chainId: 1952, processorSource: "xlayer-testnet", tokenSymbol: "dUSD", sessionId: "testnet-deployment",
        availability: { "data.extract.json": 1 },
      }));
      return;
    }
    if (request.method === "POST" && request.url === "/api/intents") {
      assert.equal(request.headers["x-workspace-deployment"], "testnet-deployment");
      let body = "";
      for await (const chunk of request) body += String(chunk);
      opened.push(JSON.parse(body));
      response.writeHead(202).end(JSON.stringify({ id: jobId }));
      return;
    }
    inspected.push(request.url ?? "");
    response.end(JSON.stringify({
      id: jobId, capability: "data.extract.json", status: "paid",
      bids: [{ name: "Extractor", fee: "1.75", history: { resolved: 12, verified: 12 } }],
      winner: { name: "Extractor", fee: "1.75", history: { resolved: 12, verified: 12 } },
      settlement: { transaction: "0x" + "b".repeat(64), paid: "1.75", refunded: "0.25" },
      canDraft: true, handoff: { id: "private-draft" }, source: "private test fixture",
    }));
  });
  await new Promise<void>((resolve) => coordinator.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => coordinator.close(() => resolve())));
  const address = coordinator.address();
  assert.ok(address && typeof address === "object");
  const preview = createBuyerPreview("http://127.0.0.1:" + address.port, site, "example-test-code");
  const endpoint = site + "/api/preview?example=1";
  const run = (body: object) => preview.fetch(new Request(endpoint, {
    method: "POST", headers: { Origin: site, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  assert.equal((await run({ work: { document: "Do not send this to the provider" }, maxFee: "99.99" })).status, 400);
  assert.equal(opened.length, 0);

  const first = await run({});
  const retry = await run({});
  assert.equal(first.status, 202);
  assert.equal(retry.status, 202);
  const { id, ticket } = await first.json();
  assert.equal(id, jobId);
  assert.equal((await retry.json()).id, id);
  assert.equal(opened.length, 2);
  assert.deepEqual(opened[0], opened[1]);
  assert.match(String(opened[0].requestId), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(opened[0].maxFee, "2.00");
  assert.equal(opened[0].minutes, 4);
  assert.deepEqual(opened[0].work, {
    capability: "data.extract.json", document: "Project: Nightwatch\nRelease: 2.4\nOwner: Platform",
  });

  const read = (ticket: string) => preview.fetch(new Request(endpoint, { headers: { "X-Routemill-Example": ticket } }));
  assert.equal((await read(ticket.replace("a", "c"))).status, 404);
  assert.deepEqual(inspected, []);
  const result = await read(ticket);
  assert.equal(result.status, 200);
  const record = await result.json();
  assert.equal(record.status, "paid");
  assert.equal(record.publicExample, true);
  assert.equal(record.settlement.paid, "1.75");
  assert.equal(record.winner.history, undefined);
  assert.equal(record.bids[0].history, undefined);
  assert.equal(record.canDraft, undefined);
  assert.equal(record.handoff, undefined);
  assert.equal(record.source, undefined);
  assert.deepEqual(inspected, ["/api/intents/" + jobId]);
});
