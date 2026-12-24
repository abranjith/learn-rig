import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

function openFolderForm() {
  fireEvent.click(screen.getByRole("button", { name: "Add a course" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a folder" }));
}

it("offers a new course first, and goes back to the choices", async () => {
  fakeApi((url) =>
    Response.json(url.pathname === "/api/settings" ? settings : { rigs: [], unreadable: [] }),
  );
  const { router } = renderShell();
  fireEvent.click(screen.getByRole("button", { name: "Add a course" }));
  const dialog = within(screen.getByRole("dialog", { name: "Add a course" }));
  const create = dialog.getByRole("link", { name: "Create a new course" });
  const folder = () => dialog.getByRole("button", { name: "Add a folder" });
  expect([create.dataset.variant, folder().dataset.variant]).toEqual(["primary", "outline"]);
  expect(dialog.queryByLabelText("Folder path")).toBeNull();
  fireEvent.click(folder());
  expect(document.activeElement).toBe(dialog.getByLabelText("Folder path"));
  fireEvent.click(dialog.getByRole("button", { name: "Back" }));
  expect(document.activeElement).toBe(folder());

  // Closing goes back to the choices too.
  fireEvent.click(folder());
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Add a course" }));
  fireEvent.click(screen.getByRole("link", { name: "Create a new course" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/create-course"));
});

it("trims a folder, refreshes the list and explains git consent", async () => {
  let registered = false;
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (init.method === "POST") {
      registered = true;
      return Response.json({ ...rig, insideGitRepository: false }, { status: 201 });
    }
    return Response.json({ rigs: registered ? [rig] : [], unreadable: [] });
  });
  renderShell();
  openFolderForm();
  const dialog = screen.getByRole("dialog");
  const add = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Add course" });
  expect(add.disabled).toBe(true);
  fireEvent.change(within(dialog).getByLabelText("Folder path"), {
    target: { value: "  /sample/rig  " },
  });
  fireEvent.click(add);
  expect(await screen.findByRole("link", { name: rig.title })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("Added")).toBeTruthy();
  expect(screen.getByText("--git-init")).toBeTruthy();
  expect(fetcher.mock.calls.find(([, init]) => init.method === "POST")?.[1].body).toBe(
    '{"path":"/sample/rig"}',
  );
});

it.each([422, 409])("shows registration errors (%i)", async (status) => {
  fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (init.method !== "POST") return Response.json({ rigs: [], unreadable: [] });
    return Response.json(
      {
        error:
          status === 422
            ? {
                code: "invalid_request",
                message: "Invalid folder",
                issues: [{ path: "manifest", message: "Required" }],
              }
            : { code: "duplicate_uuid", message: "This uuid is used by another folder" },
      },
      { status },
    );
  });
  renderShell();
  openFolderForm();
  fireEvent.change(screen.getByLabelText("Folder path"), { target: { value: "/sample/rig" } });
  fireEvent.click(screen.getByRole("button", { name: "Add course" }));
  await screen.findByText(
    status === 422 ? "manifest · Required" : "A course with this identity already exists.",
  );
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
