import { expect, it } from "vitest";
import { pageDetails } from "../../src/sources/page-details.js";

const page = (head: string) => `<html><head>${head}</head><body>Written 2020-02-02</body></html>`;
const meta = (key: string, value: string) => `<meta ${key} content="${value}">`;

it.each([
  ["article:published_time", meta('property="article:published_time"', "2024-05-01T08:00Z")],
  ["a name", meta('name="DC.date.issued"', "2024-05-01")],
  ["an itemprop", meta('itemprop="datePublished"', "2024-05-01")],
  [
    "linked data",
    '<script type="application/ld+json">{"@graph":[{"a":1},{"datePublished":"2024-05-01"}]}</script>',
  ],
])("reads the day of publication from %s", (_name, head) => {
  expect(pageDetails(page(head)).published).toBe("2024-05-01");
});

it("takes the best statement, and only a real date", () => {
  const both =
    meta('name="date"', "2021-01-01") + meta('property="article:published_time"', "2024-05-01");
  expect(pageDetails(page(both)).published).toBe("2024-05-01");
  for (const bad of ["May 2024", "2024-13-40", ""]) {
    expect(pageDetails(page(meta('name="date"', bad)))).toEqual({});
  }
  expect(pageDetails(page('<script type="application/ld+json">{broken</script>'))).toEqual({});
});

it("never takes a date from the text, and tidies the title", () => {
  expect(pageDetails(page("<title>\n A  page </title>"))).toEqual({ title: "A page" });
  expect(pageDetails("plain")).toEqual({});
});
