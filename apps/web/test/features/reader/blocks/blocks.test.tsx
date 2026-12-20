import { layerBodySchema } from "@learn-rig/contract";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { Markdown } from "../../../../src/features/reader/blocks/markdown.js";
import { renderBlocks } from "../../../../src/features/reader/blocks/render-blocks.js";
import { layer } from "../../../support/fake-api.js";

it("renders plain markdown, emphasis, code and only the allowed links", () => {
  const links = [
    "node:other/L1",
    "https://example.org/docs",
    "mailto:reader@example.org",
    "http://example.org",
    "",
  ];
  const { container } = render(
    <MemoryRouter>
      <Markdown
        rig="sample"
        node={
          {
            type: "paragraph",
            children: [
              { type: "emphasis", children: [{ type: "text", value: "important" }] },
              { type: "inlineCode", value: "example()" },
              ...links.map((url, index) => ({
                type: "link",
                url,
                children: [{ type: "text", value: `link ${index}` }],
              })),
              { type: "html", value: "<img src='/hidden'>" },
            ],
          } as Parameters<typeof Markdown>[0]["node"]
        }
      />
    </MemoryRouter>,
  );
  expect(container.querySelector("em")?.textContent).toBe("important");
  expect(container.querySelector("code")?.textContent).toBe("example()");
  expect(screen.getByRole("link", { name: "link 0" }).getAttribute("href")).toBe(
    "/courses/sample/topics/other/1",
  );
  expect(screen.getByRole("link", { name: "link 1" }).getAttribute("rel")).toBe(
    "noopener noreferrer",
  );
  expect(screen.getByRole("link", { name: "link 2" }).getAttribute("target")).toBe("_blank");
  expect(container.textContent).toContain("link 3");
  expect(screen.queryByRole("link", { name: "link 3" })).toBeNull();
  expect(container.querySelector("img")).toBeNull();
});

it("renders a comparison and nested analogy, with an inert notice for other blocks", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const parsed = layerBodySchema.parse({
    ...layer.body,
    beats: [{ cite: [], blocks: [{ kind: "new-block", data: "<script>ignore</script>" }] }],
  });
  render(
    <MemoryRouter>
      {renderBlocks(
        [
          { kind: "compare", columns: ["First", "Second"], rows: [["a", "b"]] },
          {
            kind: "callout",
            type: "tip",
            blocks: [{ kind: "analogy", familiar: "Example", concept: "Idea", blocks: [] }],
          },
          ...(parsed.beats[0]?.blocks ?? []),
        ],
        { rig: "sample" },
      )}
    </MemoryRouter>,
  );
  expect(screen.getByRole("columnheader", { name: "First" }).getAttribute("scope")).toBe("col");
  expect(screen.getByText("Where this breaks")).toBeTruthy();
  expect(screen.getByText("Not stated")).toBeTruthy();
  expect(screen.getByText(/can't show this content/)).toBeTruthy();
});
