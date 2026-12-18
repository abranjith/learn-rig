import { screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readerPath } from "../../../src/features/rig-home/topic-list.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const observed: Array<(entries: { isIntersecting: boolean }[]) => void> = [];
class FakeObserver {
  readonly #callback: (entries: { isIntersecting: boolean }[]) => void;
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.#callback = callback;
  }
  observe() {
    observed.push(this.#callback);
  }
  disconnect() {}
}

afterEach(() => {
  observed.length = 0;
  localStorage.clear();
  vi.unstubAllGlobals();
});

function serve(read: () => Response) {
  return fakeApi(
    (url, init) => {
      if (url.pathname.endsWith("/read") && init.method === "POST") return read();
      if (url.pathname === "/api/settings") return Response.json(settings);
      if (url.pathname === "/api/today" || url.pathname.endsWith("/mastery"))
        return new Response(null, { status: 404 });
      if (url.pathname.endsWith("/questions"))
        return Response.json({
          items: [],
          poolSize: 0,
          unansweredCount: 0,
          answeredCount: 0,
          flaggedCount: 0,
          personalBest: null,
          replayable: false,
        });
      if (url.pathname.includes("/layers/")) return Response.json(layer);
      return Response.json(url.pathname.includes("/nodes/") ? node : detail);
    },
    { progress: false },
  );
}
const reads = (fetcher: ReturnType<typeof fakeApi>) =>
  fetcher.mock.calls.filter(
    ([url, init]) => url.pathname.endsWith("/read") && init.method === "POST",
  );

it("records a scroll-mode read when the end of the layer comes into view, once", async () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  localStorage.setItem("learn-rig.reader-mode", "scroll");
  const fetcher = serve(() => Response.json({ recorded: true }));
  renderShell(readerPath(rig.uuid, node.id));
  await screen.findByText("The closing beat");
  await waitFor(() => expect(observed.length).toBeGreaterThan(0));
  expect(reads(fetcher)).toHaveLength(0);
  for (const callback of observed) callback([{ isIntersecting: false }]);
  expect(reads(fetcher)).toHaveLength(0);
  for (const callback of [...observed]) callback([{ isIntersecting: true }]);
  for (const callback of [...observed]) callback([{ isIntersecting: true }]);
  await waitFor(() => expect(reads(fetcher)).toHaveLength(1));
});

it("retries a failed read once and never shows an error to the reader", async () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  localStorage.setItem("learn-rig.reader-mode", "scroll");
  const fetcher = serve(() =>
    Response.json({ error: { code: "internal", message: "x" } }, { status: 500 }),
  );
  renderShell(readerPath(rig.uuid, node.id));
  await screen.findByText("The closing beat");
  await waitFor(() => expect(observed.length).toBeGreaterThan(0));
  for (const callback of [...observed]) callback([{ isIntersecting: true }]);
  await waitFor(() => expect(reads(fetcher)).toHaveLength(2), { timeout: 5000 });
  expect(screen.queryByText("The server could not complete the request. Try again.")).toBeNull();
});
