import type { Job } from "@learn-rig/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readJobEvents, useJobStream } from "../../../src/features/jobs/stream.js";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const job: Job = {
  id,
  op: "review",
  origin: "shell",
  opVersion: "1",
  rigId: "paper",
  rigUuid: null,
  args: {},
  status: "running",
  exitCode: null,
  decision: null,
  decidedAt: null,
  revertJobId: null,
  parentJobId: null,
  startedAt: 1,
  endedAt: null,
  createdAt: 1,
  updatedAt: 1,
  commits: [],
};

class FakeSocket extends EventTarget {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  send = vi.fn();
  close = vi.fn();
  constructor() {
    super();
    FakeSocket.instances.push(this);
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  message(message: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }

  end(code: number) {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { code }));
  }
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  window.sessionStorage.setItem("learn-rig.session-token", "test-token");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function stream() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const onOutput = vi.fn();
  const onReset = vi.fn();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return {
    ...renderHook(() => useJobStream(id, { onOutput, onReset }), { wrapper }),
    onOutput,
    onReset,
    client,
    invalidate,
  };
}

const snapshot = { type: "snapshot", job, events: [], output: "first", truncated: true };
const event = {
  v: 1,
  at: "2026-12-16T00:00:00.000Z",
  jobId: id,
  seq: 0,
  type: "task_start",
  taskId: "node",
  scope: "node:node",
  attempt: 1,
};

it("authenticates, processes the stream in order, and refreshes caches on completion", () => {
  const { result, onReset, onOutput, client, invalidate } = stream();
  const ws = FakeSocket.instances[0];
  if (!ws) throw new Error("Missing test socket");
  act(() => {
    ws.open();
    ws.message(snapshot);
    ws.message({ type: "output", data: "second" });
    ws.message({ type: "event", event });
  });
  expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: "auth", token: "test-token" }));
  expect(onReset).toHaveBeenCalledBefore(onOutput);
  expect(onOutput.mock.calls).toEqual([["first"], ["second"]]);
  expect(result.current.truncated).toBe(true);
  expect(result.current.events).toEqual([event]);
  result.current.send("y");
  expect(ws.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "input", data: "y" }));
  const finished = { ...job, status: "succeeded" };
  act(() => ws.message({ type: "status", job: finished }));
  result.current.send("late");
  expect(ws.send).toHaveBeenCalledTimes(2);
  expect(client.getQueryData(["job", id])).toEqual(finished);
  act(() => ws.end(1000));
  expect(result.current.connection).toBe("closed");
  for (const queryKey of [
    ["job", id],
    ["jobs"],
    ["job-changes", id],
    ["rig"],
    ["rigs"],
    ["search"],
  ]) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey });
  }
});

it("reconnects with backoff, replaces state on snapshot, and closes on unmount", () => {
  vi.useFakeTimers();
  const { result, onReset, onOutput, unmount } = stream();
  act(() => {
    FakeSocket.instances[0]?.open();
    FakeSocket.instances[0]?.message(snapshot);
    FakeSocket.instances[0]?.message({ type: "event", event });
    FakeSocket.instances[0]?.end(1013);
  });
  expect(result.current.connection).toBe("connecting");
  act(() => vi.advanceTimersByTime(499));
  expect(FakeSocket.instances).toHaveLength(1);
  act(() => vi.advanceTimersByTime(1));
  const ws = FakeSocket.instances[1];
  act(() => {
    ws?.open();
    ws?.message({ ...snapshot, output: "replacement", truncated: false });
  });
  expect(onReset).toHaveBeenCalledTimes(2);
  expect(onOutput).toHaveBeenLastCalledWith("replacement");
  expect(result.current.events).toEqual([]);
  unmount();
  expect(ws?.close).toHaveBeenCalledOnce();
});

it.each([
  [4401, "Session expired"],
  [4404, "Task not found"],
] as const)("handles terminal close %s and ignores invalid messages", (code, message) => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { result, onOutput } = stream();
  act(() => {
    FakeSocket.instances[0]?.message({ type: "output", data: 11 });
    FakeSocket.instances[0]?.end(code);
  });
  expect(warn).toHaveBeenCalledOnce();
  expect(onOutput).not.toHaveBeenCalled();
  expect(result.current.connection).toBe("failed");
  expect(result.current.lastError?.message).toContain(message);
});

const childId = "01ARZ3NDEKTSV4RRFFQ69G5FB1";
const other = "01ARZ3NDEKTSV4RRFFQ69G5FB2";
const childJob = { ...job, id: childId, op: "author", parentJobId: id };

it("follows the job inside a job by its own numbers, and ignores any other", () => {
  const { result } = stream();
  const ws = FakeSocket.instances[0];
  if (!ws) throw new Error("Missing test socket");
  const own = (seq: number) => ({ ...event, seq });
  const inside = (seq: number, jobId = childId) => ({ ...event, jobId, seq });
  act(() => {
    ws.open();
    ws.message({ ...snapshot, events: [own(7)] });
    ws.message({ type: "child", job: childJob, events: [inside(0), inside(1)] });
    ws.message({ type: "event", event: inside(1) });
    ws.message({ type: "event", event: inside(2) });
    ws.message({ type: "event", event: inside(3, other) });
    ws.message({ type: "event", event: own(7) });
    ws.message({ type: "event", event: own(8) });
  });
  expect(result.current.events.map(({ seq }) => seq)).toEqual([7, 8]);
  expect(result.current.child?.job.id).toBe(childId);
  expect(result.current.child?.events.map(({ seq }) => seq)).toEqual([0, 1, 2]);
  act(() => ws.message({ type: "child", job: { ...childJob, id: other }, events: [] }));
  act(() => ws.message({ type: "event", event: inside(9) }));
  expect(result.current.child).toMatchObject({ job: { id: other }, events: [] });
  act(() => ws.message(snapshot));
  expect(result.current.child).toBeUndefined();
});

it("keeps only the latest tool of each task", () => {
  const { result } = stream();
  const tool = (seq: number, taskId: string) => ({
    ...event,
    seq,
    taskId,
    scope: undefined,
    type: "agent_event",
    event: { type: "tool_call", seq },
  });
  act(() => {
    FakeSocket.instances[0]?.message(snapshot);
    for (const [seq, task] of [
      [1, "a"],
      [2, "b"],
      [3, "a"],
      [4, "a"],
    ] as const)
      FakeSocket.instances[0]?.message({ type: "event", event: tool(seq, task) });
  });
  expect(result.current.events.map(({ seq }) => seq)).toEqual([2, 4]);
});

it("refetches only the course that was reloaded, by either of its names", () => {
  const uuid = "00000000-0000-4000-8000-000000000001";
  const { client } = stream();
  const keys = [
    ["rig", uuid],
    ["rig", "paper"],
    ["node", "paper", "topic"],
    ["layer", uuid, "topic", "L0"],
    ["arena", uuid],
    ["mastery", uuid],
    ["rigs"],
  ];
  const others = [["rig", "another"], ["layer", "another", "topic", "L0"], ["settings"], ["today"]];
  for (const key of [...keys, ...others]) client.setQueryData(key, {});
  client.setQueryData(["rigs"], { rigs: [{ uuid, id: "paper" }] });
  act(() => FakeSocket.instances[0]?.message({ type: "content", rig: uuid }));
  const stale = (key: unknown[]) => client.getQueryState(key)?.isInvalidated;
  expect(keys.map(stale)).toEqual(keys.map(() => true));
  expect(others.map(stale)).toEqual(others.map(() => false));
});

it("reads the whole log of a job once", async () => {
  const read = readJobEvents(id);
  const socket = FakeSocket.instances[0];
  socket?.message({ ...snapshot, events: [event] });
  expect(await read).toEqual([event]);
  expect(socket?.close).toHaveBeenCalled();

  const lost = readJobEvents(id);
  FakeSocket.instances[1]?.end(1006);
  await expect(lost).rejects.toThrow("Could not connect");
});
