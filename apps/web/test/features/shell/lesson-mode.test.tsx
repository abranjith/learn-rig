import type { Settings } from "@learn-rig/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { SettingsProvider } from "../../../src/features/shell/settings-provider.js";
import { useLessonMode } from "../../../src/features/shell/use-lesson-mode.js";
import { fakeApi, settings } from "../../support/fake-api.js";

function Mode() {
  return <p data-testid="mode">{useLessonMode()}</p>;
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <SettingsProvider>{children}</SettingsProvider>
    </QueryClientProvider>
  );
}

function serve(initial: Settings, options: { hold?: Promise<void>; fail?: boolean } = {}) {
  let state = initial;
  return fakeApi(async (_url, init) => {
    if (init.method === "PATCH") {
      state = { ...state, ...JSON.parse(String(init.body)) };
      return Response.json(state);
    }
    await options.hold;
    if (options.fail)
      return Response.json({ error: { code: "internal", message: "Down" } }, { status: 500 });
    return Response.json(state);
  });
}

const patches = (fetcher: ReturnType<typeof fakeApi>) =>
  fetcher.mock.calls.filter(([, init]) => init.method === "PATCH").map(([, init]) => init.body);

describe("useLessonMode", () => {
  it("uses the cached mode while settings load, then the saved one", async () => {
    localStorage.setItem("learn-rig.lesson-mode", "step");
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    serve({ ...settings, lessonMode: "scroll" }, { hold });
    render(wrap(<Mode />));
    expect(screen.getByTestId("mode").textContent).toBe("step");
    release();
    await waitFor(() => expect(screen.getByTestId("mode").textContent).toBe("scroll"));
    expect(localStorage.getItem("learn-rig.lesson-mode")).toBe("scroll");
  });

  it("defaults to scroll with nothing cached and keeps it when settings fail", async () => {
    const fetcher = serve(settings, { fail: true });
    render(wrap(<Mode />));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(screen.getByTestId("mode").textContent).toBe("scroll");
  });
});

describe("moving the old toggle's choice into settings", () => {
  it("saves step once when the old toggle chose it and settings say scroll", async () => {
    localStorage.setItem("learn-rig.reader-mode", "step");
    const fetcher = serve(settings);
    const { rerender } = render(wrap(<Mode />));
    await waitFor(() => expect(screen.getByTestId("mode").textContent).toBe("step"));
    expect(patches(fetcher)).toEqual(['{"lessonMode":"step"}']);
    expect(localStorage.getItem("learn-rig.reader-mode")).toBeNull();
    rerender(wrap(<Mode />));
    await waitFor(() => expect(screen.getByTestId("mode").textContent).toBe("step"));
    expect(patches(fetcher)).toHaveLength(1);
  });

  it.each([
    ["step", "step"],
    ["scroll", "scroll"],
    ["scroll", "step"],
  ] as const)("old %s and saved %s send no change and clear the old key", async (old, saved) => {
    localStorage.setItem("learn-rig.reader-mode", old);
    const fetcher = serve({ ...settings, lessonMode: saved });
    render(wrap(<Mode />));
    await waitFor(() => expect(screen.getByTestId("mode").textContent).toBe(saved));
    await waitFor(() => expect(localStorage.getItem("learn-rig.reader-mode")).toBeNull());
    expect(patches(fetcher)).toEqual([]);
  });

  it("sends nothing without an old choice", async () => {
    const fetcher = serve(settings);
    render(wrap(<Mode />));
    await waitFor(() => expect(screen.getByTestId("mode").textContent).toBe("scroll"));
    expect(patches(fetcher)).toEqual([]);
  });
});
