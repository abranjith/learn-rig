import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

function setup({
  proposed = false,
  error,
  busy = false,
}: {
  proposed?: boolean;
  error?: Response;
  busy?: boolean;
} = {}) {
  let tried = false;
  const request = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/jobs" && init.method === "POST") {
      tried = true;
      return error ?? Response.json(jobFixture({ origin: "cli" }), { status: 202 });
    }
    if (url.pathname === "/api/jobs")
      return Response.json(tried && busy ? [jobFixture({ status: "running" })] : []);
    if (url.pathname === `/api/jobs/${id}`) return Response.json(jobFixture({ origin: "cli" }));
    if (url.pathname.endsWith("/flags")) return Response.json([]);
    return Response.json(
      proposed ? { ...detail, curriculum: { ...detail.curriculum, status: "proposed" } } : detail,
    );
  });
  const { router } = renderShell(`/courses/${rig.uuid}/tools`);
  return { request, router };
}

async function dialog(label: string) {
  const section = await screen.findByRole("region", { name: "Write and improve" });
  fireEvent.click(within(section).getByRole("button", { name: label }));
  return within(screen.getByRole("dialog", { name: label }));
}

it("submits selected author scope and level, then opens the job page", async () => {
  const { request, router } = setup();
  const form = await dialog("Go deeper");
  expect(form.getByText(/uses your plan's quota/)).toBeTruthy();
  fireEvent.click(form.getByRole("radio", { name: "One topic" }));
  fireEvent.keyDown(form.getByRole("combobox", { name: "Topic" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "First topic" }));
  fireEvent.click(form.getByText("Advanced"));
  fireEvent.click(form.getByRole("switch", { name: "Preview (changes nothing)" }));
  fireEvent.click(form.getByRole("button", { name: "Go deeper" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/activity/${id}`));
  const body = request.mock.calls.find(
    ([url, init]) => url.pathname === "/api/jobs" && init.method === "POST",
  )?.[1].body;
  expect(JSON.parse(String(body))).toMatchObject({
    op: "author",
    flags: { dryRun: true },
    args: { level: "L0", node: "first-topic" },
    terminal: { cols: 100, rows: 30 },
  });
});

it("always checks sources first", async () => {
  const { request } = setup();
  const form = await dialog("Check sources again");
  expect(form.queryByRole("checkbox", { name: /Check only/ })).toBeNull();
  expect(form.queryByText(/uses your plan's quota/)).toBeNull();
  expect(form.getByText(/You see the list before anything is rewritten/)).toBeTruthy();
  fireEvent.click(form.getByRole("checkbox", { name: "Also retry unreadable sources" }));
  fireEvent.click(form.getByText("Advanced"));
  expect(form.queryByRole("switch", { name: "Preview (changes nothing)" })).toBeNull();
  fireEvent.click(form.getByRole("button", { name: "Check sources again" }));
  await waitFor(() => {
    const body = request.mock.calls.find(([, init]) => init.method === "POST")?.[1].body;
    expect(JSON.parse(String(body))).toMatchObject({
      op: "refresh",
      args: { checkOnly: true, includeUnreadable: true },
    });
  });
});

it("shows a live job link when the start races with another job", async () => {
  setup({
    busy: true,
    error: Response.json({ error: { code: "rig_busy", message: "Busy" } }, { status: 409 }),
  });
  const form = await dialog("Mark as checked");
  fireEvent.click(form.getByRole("button", { name: "Mark as checked" }));
  expect(await form.findByText(/This course already has a task running/)).toBeTruthy();
  expect((await form.findByRole("link", { name: "Open task" })).getAttribute("href")).toBe(
    `/activity/${id}`,
  );
});

it("places a server validation issue next to its field", async () => {
  setup({
    error: Response.json(
      {
        error: {
          code: "invalid_request",
          message: "Invalid",
          issues: [{ path: "args.limit", message: "This rig limits runs to five tasks" }],
        },
      },
      { status: 422 },
    ),
  });
  const form = await dialog("Write the next stage");
  const limit = form.getByLabelText("Limit tasks");
  fireEvent.change(limit, { target: { value: "10" } });
  fireEvent.click(form.getByRole("button", { name: "Write the next stage" }));
  const issue = await form.findByText("This rig limits runs to five tasks");
  expect(limit.getAttribute("aria-describedby")).toContain(issue.id);
  expect(limit.getAttribute("aria-invalid")).toBe("true");
});

it("disables content ops for proposed curricula and still allows Add a comparison", async () => {
  setup({ proposed: true });
  const section = within(await screen.findByRole("region", { name: "Write and improve" }));
  expect(section.getAllByText("Approve the plan first")).toHaveLength(5);
  expect(section.getByRole<HTMLButtonElement>("button", { name: "Mark as checked" }).disabled).toBe(
    true,
  );
  expect(
    section.getByRole<HTMLButtonElement>("button", { name: "Add a comparison" }).disabled,
  ).toBe(false);
});
