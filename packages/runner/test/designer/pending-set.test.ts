import type { PlannedSource } from "@learn-rig/contract";
import { derivedSites } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { EDITED_MEANWHILE, mergePendingSources } from "../../src/designer/pending-set.js";
import { fixtureFiles } from "../helpers/rigs.js";
import { withUpdate } from "../helpers/update.js";

const RULES = {
  allowed: ["docs.aws.amazon.com", "learn.microsoft.com"],
  avoided: ["forum.example.com"],
};
const text = withUpdate(fixtureFiles("aws-mini"))["curriculum.yaml"] ?? "";

const page = (url: string, id = "page"): PlannedSource => ({
  id,
  via: { type: "web", tool: "web", url },
  title: "A page",
  mediaType: "text/html",
  why: "It helps.",
  openedAt: "2026-12-24T09:00:00Z",
  chars: 5000,
});
const local: PlannedSource = {
  ...page("https://x.example.org/"),
  via: { type: "local", source: "notes", path: "a.md" },
};

const setOf = (merged: ReturnType<typeof mergePendingSources>) => {
  if ("problem" in merged) throw new Error(merged.problem);
  return (
    parse(merged.text) as {
      pendingChangeSet: {
        note: string;
        sources: { node: string; planned: { id: string }[] }[];
        sites?: string[];
      };
    }
  ).pendingChangeSet;
};
const slim = (set: ReturnType<typeof setOf>) =>
  set.sources.map(({ node, planned }) => [node, planned.map(({ id }) => id)]);

describe("derivedSites", () => {
  it("lists each host that isn't allowed once, without one another covers", () => {
    const planned = [
      page("https://www.owasp.org/a"),
      page("https://owasp.org/b"),
      page("https://docs.aws.amazon.com/c"),
      page("https://eu.learn.microsoft.com/d"),
      page("https://forum.example.com/e"),
      page("https://a.example.org/f"),
      local,
    ];
    expect(derivedSites([{ node: "a", planned }], RULES)).toEqual(["a.example.org", "owasp.org"]);
  });
});

describe("mergePendingSources", () => {
  it("replaces only the given topic, in outline order, and keeps the rest of the file", () => {
    const merged = mergePendingSources(
      text,
      {
        nodes: ["instance-basics"],
        entries: { "instance-basics": [page("https://a.example.org/x", "new")] },
      },
      RULES,
    );
    const set = setOf(merged);
    expect(slim(set)).toEqual([
      ["security-overview", ["iam-introduction", "security-pillar"]],
      ["identity-policies", ["policy-evaluation", "access-control"]],
      ["instance-basics", ["new"]],
    ]);
    expect(set.sites).toEqual(["a.example.org", "owasp.org"]);
    if (!("text" in merged)) return;
    const head = text.slice(0, text.indexOf("  sources:"));
    const before = head.slice(0, head.indexOf("pendingChangeSet"));
    expect(merged.text.slice(0, before.length)).toBe(before.replaceAll("{ ", "{"));
  });

  it("drops a site that no page uses any more", () => {
    const set = setOf(
      mergePendingSources(
        text,
        {
          nodes: ["identity-policies"],
          entries: { "identity-policies": [page("https://docs.aws.amazon.com/x")] },
        },
        RULES,
      ),
    );
    expect(set.sites).toBeUndefined();
  });

  it("a topic nothing was found for has no entry, but the list stays", () => {
    const nodes = ["security-overview", "identity-policies", "instance-basics"];
    const set = setOf(mergePendingSources(text, { nodes, entries: {} }, RULES));
    expect(set.sources).toEqual([]);
    expect(set.sites).toBeUndefined();
  });

  it("two chapters keep both results, whichever comes first", () => {
    const one = {
      nodes: ["identity-policies"],
      entries: { "identity-policies": [page("https://b.example.org/1", "one")] },
    };
    const two = {
      nodes: ["instance-basics"],
      entries: { "instance-basics": [page("https://a.example.org/2", "two")] },
    };
    const both = (a: typeof one | typeof two, b: typeof one | typeof two) => {
      const first = mergePendingSources(text, a, RULES);
      if ("problem" in first) throw new Error(first.problem);
      const second = mergePendingSources(first.text, b, RULES);
      expect(setOf(second).sites).toEqual(["a.example.org", "b.example.org"]);
      return slim(setOf(second));
    };
    expect(both(one, two)).toEqual(both(two, one));
  });

  it.each([
    ["the set is gone", text.slice(0, text.indexOf("pendingChangeSet"))],
    ["the topic is gone", text.replaceAll("identity-policies", "other-policies")],
    ["the set no longer applies", text.replace("afterTrack: networking", "afterTrack: nope")],
  ])("refuses when %s", (_what, current) => {
    const change = { nodes: ["identity-policies"], entries: {} };
    expect(mergePendingSources(current, change, RULES)).toEqual({ problem: EDITED_MEANWHILE });
  });
});
