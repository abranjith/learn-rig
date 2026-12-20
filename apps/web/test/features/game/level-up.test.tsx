import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readSeenLevel, writeSeenLevel } from "../../../src/lib/storage.js";
import { fakeApi, settings, today } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

function show(level: number, calm = false) {
  fakeApi(
    (url) =>
      Response.json(
        url.pathname === "/api/today"
          ? { ...today, summary: { ...today.summary, level, nextLevelXp: 600, xp: 310 } }
          : { ...settings, calmMode: calm },
      ),
    { progress: false },
  );
  return renderShell("/settings");
}
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
});
it.each([
  [undefined, 3, false],
  [4, 2, false],
  [1, 3, true],
] as const)("silently records %s to %s with calm %s", async (seen, level, calm) => {
  if (seen) writeSeenLevel(seen);
  show(level, calm);
  await waitFor(() => expect(readSeenLevel()).toBe(level));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("celebrates a level within a rank until dismissed", async () => {
  writeSeenLevel(2);
  show(3);
  expect(await screen.findByRole("dialog", { name: "You reached level 3" })).toBeTruthy();
  expect(screen.getByText("290 XP to level 4.")).toBeTruthy();
  expect(readSeenLevel()).toBe(2);
  fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
  await waitFor(() => expect(readSeenLevel()).toBe(3));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it.each([true, false])("shows the next rank with reduced motion %s", async (reduce) => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  const animate = vi.fn();
  Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });
  writeSeenLevel(3);
  show(4);
  const dialog = await screen.findByRole("dialog", { name: "Your Sprout became a Sapling" });
  expect(dialog.querySelector("[data-stage=sapling]")).toBeTruthy();
  expect(animate).toHaveBeenCalledTimes(reduce ? 0 : 2);
  fireEvent.click(screen.getByRole("link", { name: "See your journey" }));
  expect(readSeenLevel()).toBe(4);
});

it("returns focus to the previous control on dismissal", async () => {
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  writeSeenLevel(2);
  fakeApi((url) => (url.pathname === "/api/today" ? pending : Response.json(settings)), {
    progress: false,
  });
  renderShell("/settings");
  const target = await screen.findByRole("link", { name: "Home" });
  target.focus();
  respond(
    Response.json({
      ...today,
      summary: { ...today.summary, level: 3, xp: 300, levelStartXp: 300, nextLevelXp: 600 },
    }),
  );
  const button = await screen.findByRole("button", { name: "Keep going" });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(document.activeElement).toBe(target));
});
