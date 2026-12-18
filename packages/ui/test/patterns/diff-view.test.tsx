import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { type DiffFile, DiffView } from "../../src/index.ts";

afterEach(cleanup);

const file: DiffFile = {
  path: "study.md",
  oldPath: "lesson.md",
  change: "renamed",
  binary: false,
  additions: 1,
  deletions: 1,
  truncated: false,
  hunks: [
    {
      header: "@@ -4 +7 @@",
      oldStart: 4,
      newStart: 7,
      lines: [
        { kind: "del", text: "old value" },
        { kind: "add", text: "<script>added</script>" },
      ],
    },
  ],
};

it("shows literal lines with signs and old/new line numbers", () => {
  const { container } = render(<DiffView files={[file]} />);
  expect(screen.getByRole("button", { name: /Renamed from lesson.md.*\+1 −1/ })).toBeTruthy();
  const table = within(screen.getByRole("table", { name: "Changes to study.md" }));
  expect(table.getByText("− old value")).toBeTruthy();
  expect(table.getByText("+ <script>added</script>")).toBeTruthy();
  expect(table.getByText("4")).toBeTruthy();
  expect(table.getByText("7")).toBeTruthy();
  expect(container.querySelector("script")).toBeNull();
});

it("keeps long files collapsed and supports toggling one or all files", async () => {
  const user = userEvent.setup();
  render(
    <DiffView
      files={[
        file,
        {
          ...file,
          path: "large.md",
          hunks: [
            {
              header: "@@ -1,401 +1,401 @@",
              oldStart: 1,
              newStart: 1,
              lines: Array.from({ length: 401 }, () => ({ kind: "context", text: "sample" })),
            },
          ],
        },
      ]}
    />,
  );
  expect(screen.queryByRole("table", { name: "Changes to large.md" })).toBeNull();
  await user.click(screen.getByRole("button", { name: /large.md/ }));
  expect(screen.getByRole("table", { name: "Changes to large.md" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Collapse all" }));
  expect(screen.queryAllByRole("table")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Expand all" }));
  expect(screen.getAllByRole("table")).toHaveLength(2);
});
