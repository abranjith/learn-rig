import { once } from "node:events";
import { createAdaptorServer } from "@hono/node-server";
import { type WsServerMessage, wsServerMessageSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import { JobRunner } from "../src/jobs/runner.js";
import { mountJobSockets } from "../src/ws.js";
import { fixture, token } from "./helpers/fixture.js";
import { fakePty } from "./helpers/pty.js";

let context: Awaited<ReturnType<typeof fixture>>;
let terminal: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let server: ReturnType<typeof createAdaptorServer>;
let sockets: ReturnType<typeof mountJobSockets>;
let address: string;
const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };

beforeEach(async () => {
  context = await fixture();
  terminal = fakePty();
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: terminal.pty,
    rigCommand: { file: process.execPath, args: [] },
    newJobId: () => id,
    logger,
    findRig: (uuid) => context.cache.rows.find((row) => row.uuid === uuid),
    refresh: async () => {},
  });
  let port = 0;
  const app = createApp({ token, port: () => port, logger });
  sockets = mountJobSockets(app, { token, jobs, jobsDir: context.home.layout.jobs, logger });
  server = createAdaptorServer({ fetch: app.fetch });
  sockets.injectWebSocket(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("server did not bind");
  port = bound.port;
  address = `127.0.0.1:${port}`;
});
afterEach(async () => {
  vi.useRealTimers();
  for (const peer of sockets.wss.clients) peer.terminate();
  for (const spawn of terminal.spawns) spawn.terminal.exit(1);
  await jobs.stopAll();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await context.close();
});

function start() {
  return jobs.start({
    op: "author",
    rig: context.cache.resolve("aws-mini").uuid,
    args: { level: "L0" },
  });
}
function connect(origin = `http://${address}`, job = id) {
  const ws = new WebSocket(`ws://${address}/ws/jobs/${job}`, { origin });
  const messages: WsServerMessage[] = [];
  ws.on("message", (data) =>
    messages.push(wsServerMessageSchema.parse(JSON.parse(data.toString()))),
  );
  return { ws, messages };
}
function send(ws: WebSocket, data: object) {
  ws.send(JSON.stringify(data));
}

it("authenticates, delivers the snapshot, streams output, accepts input and resize, and closes normally", async () => {
  start();
  const child = terminal.spawns[0]?.terminal;
  const { ws, messages } = connect();
  await once(ws, "open");
  send(ws, { type: "auth", token });
  await once(ws, "message");
  expect(messages[0]).toMatchObject({ type: "snapshot", job: { id, status: "running" } });
  send(ws, { type: "input", data: "hello" });
  send(ws, { type: "resize", cols: 90, rows: 25 });
  await vi.waitFor(() => expect(child?.inputs).toEqual(["hello"]));
  expect(child?.sizes).toEqual([[90, 25]]);
  child?.output("output chunk");
  await once(ws, "message");
  expect(messages[1]).toEqual({ type: "output", data: "output chunk" });
  const close = once(ws, "close");
  child?.exit(0);
  expect((await close)[0]).toBe(1000);
  expect(messages.at(-1)).toMatchObject({ type: "status", job: { status: "succeeded" } });
});

it("refuses a foreign origin before upgrading", async () => {
  const { ws } = connect("http://some-site.invalid");
  const status = await new Promise<number | undefined>((resolve) =>
    ws.once("unexpected-response", (_, response) => {
      response.resume();
      resolve(response.statusCode);
    }),
  );
  expect(status).toBe(403);
});

it("closes with 4401 for an incorrect token or no token by the deadline", async () => {
  const first = connect().ws;
  await once(first, "open");
  const wrong = once(first, "close");
  send(first, { type: "auth", token: "incorrect" });
  expect((await wrong)[0]).toBe(4401);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const second = connect().ws;
  await once(second, "open");
  const idle = once(second, "close");
  await vi.advanceTimersByTimeAsync(5_000);
  expect((await idle)[0]).toBe(4401);
});

it("closes oversized messages and unknown jobs with the agreed codes", async () => {
  const { ws } = connect();
  await once(ws, "open");
  const missing = once(ws, "close");
  send(ws, { type: "auth", token });
  expect((await missing)[0]).toBe(4404);
  const large = connect().ws;
  await once(large, "open");
  const closed = new Promise<number>((resolve) => large.once("close", resolve));
  large.send("a".repeat(65_537));
  expect(await closed).toBe(1009);
});

it("sends a final snapshot for jobs without a running PTY", async () => {
  start();
  terminal.spawns[0]?.terminal.exit(0);
  await vi.waitFor(() => expect(jobs.require(id).status).toBe("succeeded"));
  const { ws, messages } = connect();
  await once(ws, "open");
  const close = once(ws, "close");
  send(ws, { type: "auth", token });
  expect((await close)[0]).toBe(1000);
  expect(messages).toEqual([
    expect.objectContaining({
      type: "snapshot",
      job: expect.objectContaining({ status: "succeeded" }),
    }),
  ]);
});

it("bounds the rate of client messages", async () => {
  start();
  const { ws } = connect();
  await once(ws, "open");
  send(ws, { type: "auth", token });
  await once(ws, "message");
  const closed = once(ws, "close");
  for (let index = 0; index < 51; index++) send(ws, { type: "resize", cols: 100, rows: 25 });
  expect((await closed)[0]).toBe(1008);
});
