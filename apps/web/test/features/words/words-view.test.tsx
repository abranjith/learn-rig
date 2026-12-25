import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { glossary } from "../../../src/copy/glossary.js";
import { matchWords } from "../../../src/features/words/words-view.js";
import { fakeApi, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

async function open() {
  fakeApi((url) =>
    Response.json(url.pathname === "/api/rigs" ? { rigs: [], unreadable: [] } : settings),
  );
  renderShell("/words");
  await screen.findByRole("heading", { level: 1, name: "What words mean" });
  return screen.getByRole("searchbox", { name: "Find a word" });
}
const main = () => screen.getByRole("main");
const words = () => screen.getAllByRole("rowheader").map((cell) => cell.textContent);

it("lists every word with its meaning and its name on the command line", async () => {
  await open();
  expect(words()).toEqual(glossary.map(({ term }) => term));
  const course = within(
    screen.getByRole("rowheader", { name: "Course" }).closest("tr") as HTMLElement,
  );
  expect(course.getByText("rig").tagName).toBe("CODE");
  expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
    "Word",
    "Meaning",
    "On the command line",
  ]);
});

it("narrows the table while typing, and says when nothing matches", async () => {
  const filter = await open();
  await userEvent.type(filter, "  CHAPTER ");
  expect(words()).toContain("Chapter");
  expect(words().length).toBeLessThan(glossary.length);
  expect(within(main()).getByRole("status").textContent).toMatch(/^\d+ words?$/);
  await userEvent.clear(filter);
  await userEvent.type(filter, "zzz");
  expect(screen.queryByRole("table")).toBeNull();
  expect(within(main()).getByRole("status").textContent).toBe(
    "No words match. Try a shorter word.",
  );
});

it("finds a word by its command-line name", () => {
  expect(matchWords(glossary, "track").map(({ id }) => id)).toContain("chapter");
  expect(matchWords(glossary, "")).toHaveLength(glossary.length);
});
