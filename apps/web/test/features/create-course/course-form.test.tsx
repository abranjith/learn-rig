import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { creation, creationId, options } from "./fixture.js";

vi.mock("../../../src/features/jobs/stream.js", () => ({
  readJobEvents: async () => [],
  useJobStream: () => ({ events: [], child: undefined, connection: "open" }),
}));

let current = options;
let answer: () => Response;
let added: () => Response;
let picked: () => Response | Promise<Response>;
beforeEach(() => {
  current = options;
  answer = () => Response.json(creation(), { status: 202 });
});
function serve() {
  return fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/new-rig-options") return Response.json(current);
    if (url.pathname === "/api/rigs/new" && init.method === "POST") return answer();
    if (url.pathname === "/api/folder-picker") return picked();
    if (url.pathname === "/api/sources" && init.method === "POST") return added();
    if (url.pathname === `/api/jobs/${creationId}`) return Response.json(creation());
    if (url.pathname === "/api/jobs") return Response.json([]);
    return Response.json({ rigs: [], unreadable: [] });
  });
}
const refusal = (status: number, code: string, path?: string) => () =>
  Response.json(
    { error: { code, message: "private", ...(path && { issues: [{ path, message: "no" }] }) } },
    { status },
  );
async function open() {
  const requests = serve();
  const { router, unmount } = renderShell("/create-course");
  const form = await screen.findByRole("form", { name: "Create a new course" });
  const posts = () => requests.mock.calls.filter(([, init]) => init.method === "POST");
  return { requests, router, unmount, form: within(form), posts };
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
const send = () => fireEvent.click(screen.getByRole("button", { name: "Start research" }));
const GIT = "Keep this course's history with Git";
const describedBy = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

it("sends exactly what was filled in, and opens the progress page", async () => {
  const { posts, router } = await open();
  type("What do you want to learn?", "Brewing green tea");
  expect(screen.getByLabelText<HTMLInputElement>("Short name").value).toBe("brewing-green-tea");
  tick(GIT);
  send();
  await waitFor(() => expect(router.state.location.pathname).toBe(`/activity/${creationId}`));
  expect(posts()).toHaveLength(1);
  expect(posts()[0]?.[0].pathname).toBe("/api/rigs/new");
  expect(JSON.parse(String(posts()[0]?.[1].body))).toEqual({
    id: "brewing-green-tea",
    topic: "Brewing green tea",
    sources: [],
    preferSites: [],
    avoidSites: [],
    startPages: [],
    gitConsent: true,
    flags: {},
  });
});

it("sends the full form, and never a folder", async () => {
  const { posts } = await open();
  type("What do you want to learn?", "Tea");
  type(/be able to do/, "Brew it");
  type(/already know about it/, "Coffee");
  type(/How much time/, "An hour");
  type(/Compare it/, "Coffee");
  type("Short name", "my-tea");
  // An edited name no longer follows the topic.
  type("What do you want to learn?", "Green tea");
  tick(/^notes/);
  type("Sites to prefer", "tea.example.org");
  type("Sites to avoid", "ads.example.com");
  type("Pages to start from", "https://tea.example.org/start");
  type("Model", "sonnet");
  type(/Spending limit/, "2");
  tick(GIT);
  send();
  await waitFor(() => expect(posts()).toHaveLength(1));
  const sent = String(posts()[0]?.[1].body);
  expect(JSON.parse(sent)).toEqual({
    id: "my-tea",
    topic: "Green tea",
    goal: "Brew it",
    prior: "Coffee",
    time: "An hour",
    compare: "Coffee",
    sources: ["notes"],
    preferSites: ["tea.example.org"],
    avoidSites: ["ads.example.com"],
    startPages: ["https://tea.example.org/start"],
    gitConsent: true,
    flags: { model: "sonnet", maxTotalUsd: 2 },
  });
  expect(sent).not.toContain(options.library.path);
});

it("shows every problem, opens its section and goes to the first one", async () => {
  const { posts } = await open();
  type("Pages to start from", "tea");
  type(/Spending limit/, "0");
  const sections = () =>
    [...document.querySelectorAll("main details")].map((d) => d.hasAttribute("open"));
  expect(sections()).toEqual([false, false]);
  send();
  const topic = screen.getByLabelText("What do you want to learn?");
  expect(document.activeElement).toBe(topic);
  expect(topic.getAttribute("aria-invalid")).toBe("true");
  expect(describedBy(topic)).toContain("Say what you want to learn.");
  expect(describedBy(screen.getByLabelText("Short name"))).toContain("joined by hyphens");
  expect(describedBy(screen.getByLabelText("Pages to start from"))).toContain("“tea” isn't a page");
  expect(describedBy(screen.getByLabelText(/Spending limit/))).toContain("above 0");
  expect(describedBy(screen.getByRole("checkbox", { name: GIT }))).toContain("Tick this box");
  expect(sections()).toEqual([true, true]);
  expect(posts()).toEqual([]);
  // The button stays usable, and a change clears its own message only.
  type("What do you want to learn?", "Tea");
  expect(screen.queryByText("Say what you want to learn.")).toBeNull();
  expect(screen.getByText("Enter an amount above 0.")).toBeTruthy();
  send();
  expect(document.activeElement).toBe(screen.getByLabelText("Pages to start from"));
});

it("says how private the answers are at each of them", async () => {
  await open();
  for (const label of [
    "What do you want to learn?",
    /be able to do/,
    /already know about it/,
    /How much time/,
    /Compare it/,
  ])
    expect(describedBy(screen.getByLabelText(label))).toContain("Leave out anything private.");
  expect(describedBy(screen.getByLabelText("Short name"))).not.toContain("private");
});

it("asks for a Git folder only when it's needed, never ticked", async () => {
  await open();
  expect(screen.getByRole("checkbox", { name: GIT }).getAttribute("aria-checked")).toBe("false");
});

it("doesn't ask for a Git folder when it isn't needed", async () => {
  current = { ...options, needsGitConsent: false };
  await open();
  expect(screen.queryByRole("checkbox", { name: GIT })).toBeNull();
});

it("lists own sources with their kind", async () => {
  await open();
  expect(screen.getByRole("checkbox", { name: "notes Folder" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "wiki Connected source" })).toBeTruthy();
});

describe("adding a folder", () => {
  const posted = (posts: Awaited<ReturnType<typeof open>>["posts"]) =>
    posts().map(([url, init]) => [url.pathname, init.body && JSON.parse(String(init.body))]);
  const openDialog = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add a folder of your own" }));
    return within(await screen.findByRole("dialog"));
  };
  const choose = () => screen.getByRole<HTMLButtonElement>("button", { name: "Choose folder" });
  const folder = (path: string) => () => Response.json({ status: "picked", path });

  it("warns, opens the folder window, then ticks the folder and keeps the form", async () => {
    current = { ...options, sources: [] };
    picked = folder("C:\\Users\\me\\Tea Notes");
    added = () => Response.json({ id: "tea-notes", type: "local" }, { status: 201 });
    const { posts, router } = await open();
    expect(screen.getByText(/You haven't added any yet/)).toBeTruthy();
    type("What do you want to learn?", "Tea");
    const dialog = await openDialog();
    expect(dialog.getByText("AI can read everything in this folder")).toBeTruthy();
    expect(dialog.getByText(/personal, sensitive or confidential/)).toBeTruthy();
    expect(dialog.queryByRole("textbox")).toBeNull();
    expect(posts()).toEqual([]);
    fireEvent.click(choose());
    const box = await screen.findByRole("checkbox", { name: "tea-notes Folder" });
    await waitFor(() => expect(box.getAttribute("aria-checked")).toBe("true"));
    expect(posted(posts)).toEqual([
      ["/api/folder-picker", undefined],
      ["/api/sources", { id: "tea-notes", path: "C:\\Users\\me\\Tea Notes" }],
    ]);
    // Adding a folder doesn't send the form around it.
    expect(router.state.location.pathname).toBe("/create-course");
    expect(screen.getByLabelText<HTMLInputElement>("What do you want to learn?").value).toBe("Tea");
    expect(await screen.findByText("tea-notes was added and ticked.")).toBeTruthy();
  });

  it.each([
    ["/home/me/notes", "notes-2"],
    ["/home/me/茶", "folder"],
  ])("names %s %s", async (path, id) => {
    picked = folder(path);
    added = () => Response.json({ id, type: "local" }, { status: 201 });
    const { posts } = await open();
    await openDialog();
    fireEvent.click(choose());
    await waitFor(() => expect(posted(posts)[1]).toEqual(["/api/sources", { id, path }]));
  });

  it("adds nothing after a cancel in the window, and can open it again", async () => {
    picked = () => Response.json({ status: "cancelled" });
    const { posts } = await open();
    await openDialog();
    fireEvent.click(choose());
    await waitFor(() => expect(posts()).toHaveLength(1));
    await waitFor(() => expect(choose().disabled).toBe(false));
    fireEvent.click(choose());
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posted(posts).map(([path]) => path)).not.toContain("/api/sources");
  });

  it("closes the window with the dialog, and ignores its folder", async () => {
    let answer = (_: Response) => {};
    picked = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const { posts } = await open();
    const dialog = await openDialog();
    fireEvent.click(choose());
    expect(await dialog.findByText("Choose a folder in the window that opened.")).toBeTruthy();
    await waitFor(() => expect(posts()).toHaveLength(1));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(posts()[0]?.[1].signal?.aborted).toBe(true);
    answer(folder("/home/me/late")());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts()).toHaveLength(1);
  });

  it.each([
    [422, "source_folder_too_wide", "Choose a smaller folder"],
    [409, "source_id_taken", "Another source has this name"],
  ])("explains %s %s and lets the learner choose again", async (status, code, text) => {
    picked = folder("/home/me/notes");
    added = refusal(status, code, "path");
    await open();
    await openDialog();
    fireEvent.click(choose());
    expect((await screen.findByRole("alert")).textContent).toContain(text);
    expect(choose().disabled).toBe(false);
  });

  it("asks for the path only when the window can't open", async () => {
    picked = () => Response.json({ status: "unavailable" });
    added = () => Response.json({ id: "tea", type: "local" }, { status: 201 });
    const { posts } = await open();
    const dialog = await openDialog();
    fireEvent.click(choose());
    const path = await dialog.findByLabelText("Folder path");
    const add = dialog.getByRole<HTMLButtonElement>("button", { name: "Add folder" });
    expect(add.disabled).toBe(true);
    fireEvent.change(path, { target: { value: ' "/home/me/Tea" ' } });
    fireEvent.click(add);
    await waitFor(() =>
      expect(posted(posts)[1]).toEqual(["/api/sources", { id: "tea", path: "/home/me/Tea" }]),
    );
  });
});

it("explains a missing folder for courses, and tries again", async () => {
  current = { ...options, library: { path: "/drive/courses", state: "missing" } };
  serve();
  renderShell("/create-course");
  await screen.findByRole("heading", { name: "We can't find the folder for your courses" });
  expect(screen.getByText("/drive/courses").tagName).toBe("CODE");
  expect(screen.queryByRole("form")).toBeNull();
  current = options;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("form", { name: "Create a new course" })).toBeTruthy();
});

it("offers a retry when the form can't be loaded", async () => {
  let broken = true;
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (broken) return Response.json({ error: { code: "x", message: "no" } }, { status: 400 });
    return Response.json(current);
  });
  renderShell("/create-course");
  const retry = await screen.findByRole("button", { name: "Retry" });
  broken = false;
  fireEvent.click(retry);
  expect(await screen.findByRole("form", { name: "Create a new course" })).toBeTruthy();
});

async function sendValid() {
  const opened = await open();
  type("What do you want to learn?", "Tea");
  tick(GIT);
  send();
  return opened;
}

it.each([
  [409, "course_id_taken", "id", "Short name", "You already have a course or folder"],
  [409, "git_consent_required", "gitConsent", GIT, "Tick this box"],
  [422, "invalid_request", "topic", "What do you want to learn?", "Check your input"],
])("shows a %i %s at its field", async (status, code, path, label, text) => {
  answer = refusal(status, code, path);
  const { requests } = await sendValid();
  const field = screen.getByLabelText(label);
  await waitFor(() => expect(describedBy(field)).toContain(text));
  await waitFor(() => expect(document.activeElement).toBe(field));
  expect(
    requests.mock.calls.filter(([url]) => url.pathname === "/api/new-rig-options").length,
  ).toBeGreaterThan(1);
});

it("shows a refused source, which can't be chosen any more", async () => {
  answer = () => {
    current = { ...options, sources: options.sources.slice(1) };
    return refusal(422, "source_not_registered", "sources.0")();
  };
  await open();
  type("What do you want to learn?", "Tea");
  tick(/^notes/);
  tick(GIT);
  send();
  expect(
    await screen.findByText("One of these sources is no longer set up. Choose again."),
  ).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /^notes/ })).toBeNull());
});

it("shows any other refusal above the button", async () => {
  answer = refusal(409, "too_many_jobs");
  await sendValid();
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Too many tasks are running. Try again when one finishes.",
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start research" }).disabled).toBe(
    false,
  );
});

it("shows the session page when the link has expired", async () => {
  answer = () => new Response(null, { status: 401 });
  await sendValid();
  expect(await screen.findByText("rig serve")).toBeTruthy();
});

it("sends one request for a double click", async () => {
  let release: (response: Response) => void = () => {};
  answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    }) as unknown as Response;
  const { posts } = await open();
  type("What do you want to learn?", "Tea");
  tick(GIT);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Start research" });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(button.textContent).toBe("Starting…"));
  expect(button.disabled).toBe(true);
  expect(posts()).toHaveLength(1);
  await act(async () => release(Response.json(creation(), { status: 202 })));
});

it("keeps the answers for a reload, but not the consent", async () => {
  const { unmount } = await open();
  type("What do you want to learn?", "Tea");
  tick(GIT);
  tick(/^notes/);
  unmount();
  await open();
  expect(screen.getByLabelText<HTMLInputElement>("What do you want to learn?").value).toBe("Tea");
  expect(screen.getByRole("checkbox", { name: /^notes/ }).getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(screen.getByRole("checkbox", { name: GIT }).getAttribute("aria-checked")).toBe("false");
  expect(localStorage.length === 0 || !JSON.stringify({ ...localStorage }).includes("Tea")).toBe(
    true,
  );
});

it("works without browser storage for the draft", async () => {
  await open();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("full");
  });
  type("What do you want to learn?", "Tea");
  expect(screen.getByLabelText<HTMLInputElement>("Short name").value).toBe("tea");
});
