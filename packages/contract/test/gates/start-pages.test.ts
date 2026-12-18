import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  newArgsSchema,
  startPageProblem,
  startPagesSchema,
  withoutFragment,
} from "../../src/index.js";
import { check, edit, errorsOf, paperRigFiles, withCode } from "../helpers/rig-files.js";

const PAGE = "https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html";
const MANIFEST = "rig.yaml";

const FIXTURE_PAGES = `startPages:\n  - ${PAGE}\n`;

async function withPages(pages: string, contract = "^1.1.0") {
  let files = await paperRigFiles("aws-mini");
  if (pages !== FIXTURE_PAGES) {
    files = edit(files, MANIFEST, FIXTURE_PAGES, pages);
  }
  if (contract !== "^1.1.0") {
    files = edit(files, MANIFEST, "contract: ^1.1.0", `contract: ${contract}`);
  }
  return files;
}

describe("startPages (Rig Contract 1.1)", () => {
  it("the contract is 1.2.0, and aws-mini's starting page is valid", async () => {
    expect(CONTRACT_VERSION).toBe("1.2.0");
    const { result, diagnostics } = await check(await paperRigFiles("aws-mini"));
    expect(result.rig?.manifest.startPages).toEqual([PAGE]);
    expect(errorsOf(diagnostics)).toEqual([]);
  });

  it("a subdomain of an allowed domain passes", async () => {
    const files = await withPages("startPages:\n  - https://guide.docs.aws.amazon.com/start\n");
    expect(errorsOf((await check(files)).diagnostics)).toEqual([]);
  });

  it("a host outside the web domains is startPage.domain", async () => {
    const files = await withPages("startPages:\n  - https://example.org/start\n");
    const found = withCode((await check(files)).diagnostics, "startPage.domain");
    expect(found).toHaveLength(1);
    expect(found[0]?.field).toBe("startPages[0]");
  });

  it("startPages with a range that admits 1.0.x is manifest.contract.feature", async () => {
    for (const range of ["^1.0.0", '">=1.0.0"', "1.x"]) {
      const files = await withPages(`startPages:\n  - ${PAGE}\n`, range);
      expect(withCode((await check(files)).diagnostics, "manifest.contract.feature")).toHaveLength(
        1,
      );
    }
    const ok = await withPages(`startPages:\n  - ${PAGE}\n`, '">=1.1.0 <2.0.0"');
    const checked = await check(ok);
    expect(checked.result.rig?.manifest.contract).toBe(">=1.1.0 <2.0.0");
    expect(errorsOf(checked.diagnostics)).toEqual([]);
  });

  it("a 1.0 rig without startPages loads unchanged", async () => {
    const files = await withPages("", "^1.0.0");
    const { result, diagnostics } = await check(files);
    expect(result.compatibility).toBe("compatible");
    expect(result.rig?.manifest.startPages).toBeUndefined();
    expect(errorsOf(diagnostics)).toEqual([]);
  });

  it.each([
    ["http://docs.aws.amazon.com/a", "https"],
    ["https://docs.aws.amazon.com/a#intro", "fragment"],
    ["https://u:p@docs.aws.amazon.com/a", "credentials"],
    ["https://docs.aws.amazon.com:8443/a", "port"],
    ["not a url", "URL"],
  ])("%s is refused (%s)", (url, word) => {
    expect(startPageProblem(url)).toContain(word);
    expect(startPagesSchema.safeParse([url]).success).toBe(false);
  });

  it("port 443 is the default port and is accepted", () => {
    expect(startPageProblem("https://docs.example.org:443/a")).toBeUndefined();
  });

  it("refuses duplicates and more than 20 pages", () => {
    expect(startPagesSchema.safeParse([PAGE, PAGE]).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => `https://a.example.org/${i}`);
    expect(startPagesSchema.safeParse(many).success).toBe(false);
    expect(startPagesSchema.safeParse(many.slice(0, 20)).success).toBe(true);
  });

  it("a schema error on a bad page in rig.yaml", async () => {
    const files = await withPages("startPages:\n  - http://docs.aws.amazon.com/a\n");
    expect(errorsOf((await check(files)).diagnostics).length).toBeGreaterThan(0);
  });
});

describe("startPages in the new op's args", () => {
  const base = {
    id: "demo",
    topic: "t",
    dir: "/srv/rigs/demo",
    sources: { web: { domains: ["docs.example.org"] } },
  };

  it("removes the fragment, and requires the host among the web domains", () => {
    const parsed = newArgsSchema.parse({
      ...base,
      startPages: ["https://docs.example.org/guide/start#intro"],
    });
    expect(parsed.startPages).toEqual(["https://docs.example.org/guide/start"]);
    const outside = newArgsSchema.safeParse({ ...base, startPages: ["https://other.org/a"] });
    expect(outside.success).toBe(false);
    expect(outside.error?.issues[0]?.path).toEqual(["startPages", 0]);
  });

  it("withoutFragment leaves other text alone", () => {
    expect(withoutFragment("https://a.org/x#y")).toBe("https://a.org/x");
    expect(withoutFragment("https://a.org/x")).toBe("https://a.org/x");
  });
});
