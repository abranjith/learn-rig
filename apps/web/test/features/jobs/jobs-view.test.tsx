import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { useJobs } from "../../../src/api/queries.js";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

const alternate = "01ARZ3NDEKTSV4RRFFQ69G5FAZ";
const head = Array.from({ length: 20 }, (_, index) =>
  jobFixture({
    id: `${id.slice(0, -2)}${String(index).padStart(2, "0")}`,
    createdAt: 100 - index,
    origin: index === 0 ? "cli" : "shell",
    decision: index === 0 ? "pending" : null,
  }),
);
const tail = jobFixture({ id: alternate, op: "author" });

it("pages through job history and filters loaded decisions", async () => {
  const requests = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/rigs") return Response.json({ rigs: [rig], unreadable: [] });
    return Response.json(url.searchParams.has("before") ? [tail] : head);
  });
  renderShell("/jobs");
  const table = within(await screen.findByRole("table", { name: "Job history" }));
  expect(table.getAllByRole("row")).toHaveLength(21);
  expect(table.getByText("CLI")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await table.findByRole("link", { name: "Go deeper" })).toBeTruthy();
  expect(
    requests.mock.calls
      .find(([url]) => url.searchParams.has("before"))?.[0]
      .searchParams.get("before"),
  ).toBe(head.at(-1)?.id);
  fireEvent.click(screen.getByRole("checkbox", { name: "Needs a decision" }));
  expect(table.getAllByRole("row")).toHaveLength(2);
  expect(table.getByText("Pending")).toBeTruthy();
});

it("keeps the rig filter in the URL and shows the empty state", async () => {
  const requests = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/rigs") return Response.json({ rigs: [rig], unreadable: [] });
    return Response.json([]);
  });
  const { router } = renderShell("/jobs");
  expect(await screen.findByText(/No jobs yet/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Rig" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: rig.title }));
  await waitFor(() => expect(router.state.location.search).toBe(`?rig=${rig.uuid}`));
  expect(
    requests.mock.calls.some(
      ([url]) => url.pathname === "/api/jobs" && url.searchParams.get("rig") === rig.uuid,
    ),
  ).toBe(true);
});

it("shows at most five recent jobs and links to that rig's history", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/jobs") return Response.json(head.slice(0, 6));
    if (url.pathname.endsWith("/flags")) return Response.json([]);
    return Response.json(detail);
  });
  renderShell(`/rigs/${rig.uuid}#track-track-one`);
  const recent = within(await screen.findByRole("region", { name: "Recent jobs" }));
  expect(await recent.findAllByRole("listitem")).toHaveLength(5);
  expect(recent.getByRole("link", { name: "All jobs for this rig" }).getAttribute("href")).toBe(
    `/jobs?rig=${rig.uuid}`,
  );
});

it("stops polling once no listed jobs are active", async () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  let active = true;
  const requests = fakeApi(() =>
    Response.json([jobFixture({ status: active ? "running" : "succeeded" })]),
  );
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useJobs(), { wrapper });
  try {
    await act(async () => vi.advanceTimersByTimeAsync(20));
    expect(result.current.data?.pages[0]?.[0]?.status).toBe("running");
    active = false;
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect(result.current.data?.pages[0]?.[0]?.status).toBe("succeeded");
    const calls = requests.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(4500));
    expect(requests).toHaveBeenCalledTimes(calls);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});
