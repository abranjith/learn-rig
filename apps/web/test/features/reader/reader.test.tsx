import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

it("opens the hunch, steps through cited beats and saves scroll mode", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    return Response.json(url.pathname.includes("/nodes/") ? node : detail);
  });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("What happens next?")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Start" })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\bL\d\b/);
  expect(screen.queryByText("The answer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /reveal/i }));
  expect(await screen.findByText("The answer")).toBeTruthy();
  const marker = screen.getByRole("button", { name: "Source 1" });
  marker.focus();
  fireEvent.click(marker);
  expect(await within(screen.getByRole("dialog")).findByText("cited here")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("unsourced")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Scroll" }));
  expect(localStorage.getItem("learn-rig.reader-mode")).toBe("scroll");
  fireEvent.click(screen.getByRole("button", { name: "Cheat sheet" }));
  expect(await within(screen.getByRole("dialog")).findByText("A reminder")).toBeTruthy();
});

it("links to written levels when the requested level is missing", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/layers/L0")) return Response.json(layer);
    if (url.pathname.endsWith("/layers/L1"))
      return Response.json(
        {
          error: {
            code: "layer_missing",
            message: "Missing",
            issues: [{ path: "L0", message: "Available" }],
          },
        },
        { status: 404 },
      );
    return Response.json(url.pathname.includes("/nodes/") ? { ...node, retired: true } : detail);
  });
  renderShell(readerPath(rig.uuid, node.id, "L1"));
  expect(await screen.findByText("Explore isn't written yet.")).toBeTruthy();
  expect(screen.getByText("Removed from the course")).toBeTruthy();
  expect(
    screen.getAllByRole("link", { name: "Start" }).map((link) => link.getAttribute("href")),
  ).toContain(readerPath(rig.uuid, node.id, "L0"));
});
