import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const list = (rigs: unknown[] = []) => Response.json({ rigs, unreadable: [] });
/** Serves Home, with what the folder window and adding the course answer. */
function serve(picked: () => Response | Promise<Response>, added?: () => Response) {
  let registered = false;
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/folder-picker") return picked();
    if (init.method === "POST") {
      registered = true;
      return added?.() ?? Response.json({ ...rig, insideGitRepository: false }, { status: 201 });
    }
    return list(registered ? [rig] : []);
  });
  return () =>
    fetcher.mock.calls
      .filter(([, init]) => init.method === "POST")
      .map(([url, init]) => [url.pathname, init.body && JSON.parse(String(init.body))]);
}
const pickedFolder = () => Response.json({ status: "picked", path: "/sample/rig" });
const noWindow = () => Response.json({ status: "unavailable" });
const openDialog = () => {
  fireEvent.click(screen.getByRole("button", { name: "Add a course" }));
  return within(screen.getByRole("dialog", { name: "Add a course" }));
};
const folder = () => screen.getByRole<HTMLButtonElement>("button", { name: "Add a folder" });

it("offers a new course first, then a folder", async () => {
  const posts = serve(noWindow);
  const { router } = renderShell();
  const dialog = openDialog();
  const create = dialog.getByRole("link", { name: "Create a new course" });
  expect([create.dataset.variant, folder().dataset.variant]).toEqual(["primary", "outline"]);
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(posts()).toEqual([]);
  fireEvent.click(create);
  await waitFor(() => expect(router.state.location.pathname).toBe("/create-course"));
});

it("adds the folder chosen in the window, refreshes the list and explains git consent", async () => {
  const posts = serve(pickedFolder);
  renderShell();
  openDialog();
  fireEvent.click(folder());
  expect(await screen.findByRole("link", { name: rig.title })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("Added")).toBeTruthy();
  expect(screen.getByText("--git-init")).toBeTruthy();
  expect(posts()).toEqual([
    ["/api/folder-picker", undefined],
    ["/api/rigs", { path: "/sample/rig" }],
  ]);
});

it("adds nothing after a cancel in the window, and can open it again", async () => {
  const posts = serve(() => Response.json({ status: "cancelled" }));
  renderShell();
  openDialog();
  fireEvent.click(folder());
  await waitFor(() => expect(posts()).toHaveLength(1));
  await waitFor(() => expect(folder().disabled).toBe(false));
  fireEvent.click(folder());
  await waitFor(() => expect(posts()).toHaveLength(2));
  expect(posts().map(([path]) => path)).not.toContain("/api/rigs");
});

it("closes the window with the dialog, and ignores its folder", async () => {
  let answer = (_: Response) => {};
  const posts = serve(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  renderShell();
  const dialog = openDialog();
  fireEvent.click(folder());
  expect(await dialog.findByText("Choose a folder in the window that opened.")).toBeTruthy();
  expect(folder().disabled).toBe(true);
  await waitFor(() => expect(posts()).toHaveLength(1));
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  answer(pickedFolder());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(posts()).toHaveLength(1);
});

it("asks for the path only when the window can't open, and goes back to the choices", async () => {
  const posts = serve(noWindow);
  renderShell();
  const dialog = openDialog();
  fireEvent.click(folder());
  const input = await dialog.findByLabelText("Folder path");
  expect(document.activeElement).toBe(input);
  fireEvent.click(dialog.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(document.activeElement).toBe(folder()));

  fireEvent.click(folder());
  const again = await dialog.findByLabelText("Folder path");
  const add = dialog.getByRole<HTMLButtonElement>("button", { name: "Add course" });
  expect(add.disabled).toBe(true);
  fireEvent.change(again, { target: { value: '  "/sample/rig"  ' } });
  fireEvent.click(add);
  await waitFor(() => expect(posts().at(-1)).toEqual(["/api/rigs", { path: "/sample/rig" }]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it.each([
  [422, "invalid_request", [{ path: "manifest", message: "Required" }], "manifest · Required"],
  [422, "not_a_course", [], "There is no course in this folder."],
  [409, "duplicate_uuid", undefined, "A course with this identity already exists."],
])("explains %i %s and lets the learner choose again", async (status, code, issues, text) => {
  serve(pickedFolder, () =>
    Response.json({ error: { code, message: "Refused", issues } }, { status }),
  );
  renderShell();
  openDialog();
  fireEvent.click(folder());
  expect((await screen.findByRole("alert")).textContent).toContain(text);
  expect(folder().disabled).toBe(false);
});

it("offers removal only for registrations and confirms before deleting", async () => {
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    return init.method === "DELETE"
      ? Response.json({ ...rig, availability: "unregistered", discoveredVia: null })
      : Response.json({
          rigs: [
            rig,
            {
              ...rig,
              title: "Inside library",
              uuid: `${rig.uuid.slice(0, -1)}2`,
              discoveredVia: "library",
            },
          ],
          unreadable: [],
        });
  });
  renderShell();
  const options = await screen.findByRole("button", { name: `Options for ${rig.title}` });
  expect(screen.queryByRole("button", { name: "Options for Inside library" })).toBeNull();
  async function openConfirmation() {
    fireEvent.keyDown(options, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove course" }));
    return screen.findByRole("dialog");
  }
  fireEvent.click(within(await openConfirmation()).getByRole("button", { name: "Cancel" }));
  expect(fetcher.mock.calls.some(([, init]) => init.method === "DELETE")).toBe(false);
  fireEvent.click(within(await openConfirmation()).getByRole("button", { name: "Remove course" }));
  await waitFor(() =>
    expect(fetcher.mock.calls.find(([, init]) => init.method === "DELETE")?.[0].pathname).toBe(
      `/api/rigs/${rig.uuid}`,
    ),
  );
});
