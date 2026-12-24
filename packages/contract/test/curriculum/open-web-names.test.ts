import { describe, expect, it } from "vitest";
import {
  checkNames,
  hasPrivateSources,
  type OpenWebName,
  openWebNames,
  openWebNamesDigest,
  type Rig,
  sharedNames,
} from "../../src/index.js";
import { check, paperRigFiles, type RigFiles, withUpdate } from "../helpers/rig-files.js";

async function rigOf(files: RigFiles): Promise<Rig> {
  const { result } = await check(files);
  if (result.rig === undefined) throw new Error("the rig does not load");
  return result.rig;
}
const aws = async () => rigOf(await paperRigFiles("aws-mini"));
const updated = async () => rigOf(withUpdate(await paperRigFiles("aws-mini")));

/** aws-mini without anything that points to a private source. */
async function publicRig(): Promise<Rig> {
  const rig = await aws();
  const { sourcePolicy } = rig.manifest;
  const isWeb = ({ via }: { via: { type: string } }) => via.type === "web";
  return {
    ...rig,
    manifest: { ...rig.manifest, sourcePolicy: { ...sourcePolicy, mcp: [], local: [] } },
    content: new Map(
      [...rig.content].map(([id, node]) => [
        id,
        { ...node, sources: node.sources.filter(isWeb), planned: node.planned.filter(isWeb) },
      ]),
    ),
  };
}
const ids = (names: readonly OpenWebName[], kind: string) =>
  names.filter((entry) => entry.kind === kind).map(({ id }) => id);

describe("hasPrivateSources", () => {
  it("is false for a course that only names web pages", async () => {
    expect(hasPrivateSources(await publicRig())).toBe(false);
  });

  it.each(["local", "mcp"] as const)("is true for a %s source in the policy", async (type) => {
    const rig = await publicRig();
    const sourcePolicy = { ...rig.manifest.sourcePolicy, [type]: ["mine"] };
    expect(hasPrivateSources({ ...rig, manifest: { ...rig.manifest, sourcePolicy } })).toBe(true);
  });

  it.each([
    ["a record", "vpc-basics", "sources"],
    ["a record of a removed topic", "nat-gateways", "sources"],
    ["a planned source", "vpc-basics", "planned"],
  ])("is true for %s alone", async (_name, topic, key) => {
    const rig = await publicRig();
    const via = { type: "local", source: "mine", path: "a.md" };
    const node = rig.content.get(topic) ?? rig.content.get("vpc-basics");
    const content = new Map(rig.content).set(topic, { ...node, [key]: [{ via }] } as never);
    expect(hasPrivateSources({ ...rig, content })).toBe(true);
  });

  it("is true for a planned source that waits for approval", async () => {
    const rig = await publicRig();
    const set = (await updated()).curriculum?.pendingChangeSet;
    const via = { type: "mcp", source: "mine", tool: "read", args: {} };
    const at = (sources: unknown) =>
      ({
        ...rig,
        curriculum: { ...rig.curriculum, pendingChangeSet: { ...set, sources } },
      }) as Rig;
    expect(hasPrivateSources(at(set?.sources))).toBe(false);
    expect(hasPrivateSources(at([{ node: "vpc-basics", planned: [{ via }] }]))).toBe(true);
  });
});

describe("openWebNames", () => {
  it("lists the whole active outline for a note", async () => {
    const names = openWebNames(await aws(), { for: "outline" });
    expect(names[0]).toEqual({ kind: "course", id: "aws-mini", name: "AWS architecture" });
    expect(names.filter(({ kind }) => kind === "depth")).toEqual([
      { kind: "depth", id: "l0", name: "Overview" },
      { kind: "depth", id: "l1", name: "Working knowledge" },
    ]);
    expect(ids(names, "chapter")).toEqual(["networking", "compute"]);
    expect(ids(names, "topic")).toContain("vpc-basics");
    // Removed topics are never named.
    expect(ids(names, "topic")).not.toContain("nat-gateways");
  });

  it("adds the names that wait for approval", async () => {
    const names = openWebNames(await updated(), { for: "outline" });
    expect(ids(names, "chapter")).toEqual(["networking", "compute", "security"]);
    expect(names).toContainEqual({
      kind: "topic",
      id: "identity-policies",
      name: "Identity policies",
      chapter: "security",
    });
  });

  it("adds a new title, and files moved and added topics under their chapter", async () => {
    const rig = await aws();
    const changes = [
      { type: "move", id: "vpc-basics", toTrack: "compute" },
      { type: "rename", id: "vpc-basics", newId: "networks", title: "Your network" },
      { type: "rename", id: "instance-basics", newId: "machines" },
      { type: "rename", id: "unknown", newId: "nothing", title: "Nothing" },
      { type: "add", track: "networking", node: { id: "dns", title: "Names", requires: [] } },
    ];
    const names = openWebNames(
      {
        ...rig,
        curriculum: { ...rig.curriculum, pendingChangeSet: { note: "x", changes } } as never,
      },
      { for: "outline" },
    );
    expect(names.slice(-2)).toEqual([
      { kind: "topic", id: "networks", name: "Your network", chapter: "compute" },
      { kind: "topic", id: "dns", name: "Names", chapter: "networking" },
    ]);
  });

  it("lists only the lessons a search is for", async () => {
    const names = openWebNames(await aws(), { for: "sources", chapters: ["compute"] });
    expect(ids(names, "chapter")).toEqual(["compute"]);
    expect(ids(names, "topic")).toEqual(["compute-overview", "instance-basics"]);
    const pending = openWebNames(await updated(), { for: "sources", pending: true });
    expect(ids(pending, "chapter")).toEqual(["security", "compute"]);
    expect(ids(pending, "topic")).not.toContain("vpc-basics");
    expect(
      ids(
        openWebNames(await updated(), { for: "sources", pending: true, chapters: ["security"] }),
        "topic",
      ),
    ).toEqual(["security-overview", "identity-policies"]);
  });
});

describe("the names a learner shares", () => {
  it("a private chapter takes its topics with it", async () => {
    const names = openWebNames(await aws(), { for: "outline" });
    const shared = sharedNames(names, ["compute", "vpc-basics", "l1"]);
    expect(ids(shared, "chapter")).toEqual(["networking"]);
    expect(ids(shared, "depth")).toEqual(["l0"]);
    expect(ids(shared, "topic")).not.toContain("instance-basics");
    expect(ids(shared, "topic")).not.toContain("vpc-basics");
    expect(sharedNames(names)).toEqual(names);
  });

  it("the digest stands for the names and ids, not their order", async () => {
    const names = openWebNames(await aws(), { for: "outline" });
    const digest = await openWebNamesDigest(names);
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await openWebNamesDigest(names.toReversed())).toBe(digest);
    const changed = (entry: Partial<OpenWebName>) =>
      openWebNamesDigest(names.map((name, index) => (index === 4 ? { ...name, ...entry } : name)));
    expect(await changed({ name: "Another" })).not.toBe(digest);
    expect(await changed({ id: "another" })).not.toBe(digest);
    expect(await openWebNamesDigest(names.slice(1))).not.toBe(digest);
  });

  it("checks an agreement against the course as it is now", async () => {
    const rig = await aws();
    const scope = { for: "outline" } as const;
    const { state, digest } = await checkNames(rig, scope, {});
    expect(state).toBe("missing");
    expect((await checkNames(rig, scope, { shareNames: digest })).state).toBe("agreed");
    const fewer = { shareNames: digest, keepPrivate: ["compute"] };
    expect((await checkNames(rig, scope, fewer)).state).toBe("changed");
    expect((await checkNames(await publicRig(), scope, {})).state).toBe("agreed");
  });
});
