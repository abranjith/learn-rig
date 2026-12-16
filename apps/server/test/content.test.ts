import { layerResponseSchema, nodeDetailSchema, searchResultSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fixture, headers } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => {
  context = await fixture();
});
afterEach(async () => {
  await context.close();
});

const base = "/api/rigs/aws-mini/nodes";
it("returns canonical node detail for a former id and for overview and boss nodes", async () => {
  for (const [id, canonicalId, role] of [
    ["vpc-intro", "vpc-basics", "concept"],
    ["networking-overview", "networking-overview", "overview"],
    ["networking-boss", "networking-boss", "boss"],
  ]) {
    const response = await context.app.request(`${base}/${id}`, { headers });
    expect(response.status).toBe(200);
    expect(nodeDetailSchema.parse(await response.json())).toMatchObject({
      requestedId: id,
      canonicalId,
      role,
    });
  }
  expect((await context.app.request(`${base}/not-a-node`, { headers })).status).toBe(404);
});

it("returns the layer, citation summaries and only the active overlay", async () => {
  const path = `${base}/vpc-basics/layers/L0`;
  const first = await context.app.request(path, { headers });
  expect(first.status).toBe(200);
  const raw = await first.text();
  expect(raw).not.toContain('"position":');
  const layer = layerResponseSchema.parse(JSON.parse(raw));
  expect(layer.body.hunches.length).toBeGreaterThan(0);
  expect(layer.body.beats.every(({ id, cite }) => id && cite.length)).toBe(true);
  expect(layer.sources.map(({ id }) => id)).toEqual([
    ...new Set([
      ...layer.body.beats.flatMap(({ cite }) => cite),
      ...layer.body.cheatsheets.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
    ]),
  ]);
  expect(layer.bridge).toBeNull();
  const uuid = context.cache.resolve("aws-mini").uuid;
  const updated = await context.app.request("/api/settings", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ rigs: { [uuid]: { activeBridge: "azure" } } }),
  });
  expect(updated.status).toBe(200);
  const withBridge = layerResponseSchema.parse(
    await (await context.app.request(path, { headers })).json(),
  );
  expect(withBridge.bridge).toMatchObject({
    id: "azure",
    contentHash: expect.stringMatching(/^sha256:/),
    mappings: expect.any(Array),
  });
  const bridgeCitations =
    withBridge.bridge?.mappings.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)) ?? [];
  expect(bridgeCitations.length).toBeGreaterThan(0);
  expect(withBridge.sources.map(({ id }) => id)).toEqual([
    ...new Set([...layer.sources.map(({ id }) => id), ...bridgeCitations]),
  ]);
  expect((await context.app.request(`${base}/vpc-basics/layers/L4`, { headers })).status).toBe(404);
  const missing = await context.app.request(`${base}/networking-overview/layers/L1`, { headers });
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({
    error: { code: "layer_missing", issues: [{ path: "L0" }] },
  });
});

it("validates search inputs and returns canonical ids for former ids", async () => {
  const search = (query: string) => context.app.request(`/api/search?q=${query}`, { headers });
  expect(searchResultSchema.parse(await (await search("")).json())).toEqual([]);
  expect((await search("a".repeat(201))).status).toBe(422);
  const results = searchResultSchema.parse(await (await search("vpc-intro")).json());
  expect(results[0]).toMatchObject({ nodeId: "vpc-basics", docType: "node" });
});
