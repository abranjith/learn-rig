import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkDependencies,
  type DependencyRules,
  dependencyRulesSchema,
  type WorkspaceManifest,
} from "./dependencies.ts";

const rules: DependencyRules = dependencyRulesSchema.parse(
  JSON.parse(readFileSync(new URL("./config/dependency-rules.json", import.meta.url), "utf8")),
);

const ws = (name: string, deps: Record<string, string> = {}): WorkspaceManifest => ({
  path: `${name.replace("@learn-rig/", "x/")}/package.json`,
  name,
  dependencies: deps,
});

const WORKSPACE = "workspace:*";

/** The graph the plan allows, used as the passing baseline. */
function allowedGraph(): WorkspaceManifest[] {
  return [
    ws("@learn-rig/contract"),
    ws("@learn-rig/runner", { "@learn-rig/contract": WORKSPACE }),
    ws("@learn-rig/store", { "@learn-rig/contract": WORKSPACE }),
    ws("@learn-rig/ui", { react: "^19.0.0" }),
    ws("@learn-rig/web", { "@learn-rig/contract": WORKSPACE, "@learn-rig/ui": WORKSPACE }),
    ws("@learn-rig/server", { "@learn-rig/contract": WORKSPACE, "@learn-rig/store": WORKSPACE }),
    ws("@learn-rig/cli", {
      "@learn-rig/contract": WORKSPACE,
      "@learn-rig/runner": WORKSPACE,
      "@learn-rig/server": WORKSPACE,
      "@learn-rig/store": WORKSPACE,
    }),
  ];
}

function withManifest(
  graph: WorkspaceManifest[],
  name: string,
  patch: Partial<WorkspaceManifest>,
): WorkspaceManifest[] {
  return graph.map((manifest) => (manifest.name === name ? { ...manifest, ...patch } : manifest));
}

describe("checkDependencies", () => {
  it("accepts the dependency direction the plan allows", () => {
    expect(checkDependencies(allowedGraph(), rules)).toEqual([]);
  });

  it("explains why the server may never depend on the runner", () => {
    const graph = withManifest(allowedGraph(), "@learn-rig/server", {
      dependencies: { "@learn-rig/store": WORKSPACE, "@learn-rig/runner": WORKSPACE },
    });
    const violations = checkDependencies(graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("never imports the runner");
    expect(violations[0]?.match).toBe("dependencies: @learn-rig/runner");
  });

  it("reports an edge the rules do not allow, listing what is allowed", () => {
    const graph = withManifest(allowedGraph(), "@learn-rig/web", {
      dependencies: { "@learn-rig/ui": WORKSPACE, "@learn-rig/runner": WORKSPACE },
    });
    const [violation] = checkDependencies(graph, rules);
    expect(violation?.file).toBe("x/web/package.json");
    expect(violation?.message).toContain("@learn-rig/contract, @learn-rig/ui");
  });

  it("says a package may depend on no workspace packages when its list is empty", () => {
    const graph = withManifest(allowedGraph(), "@learn-rig/contract", {
      dependencies: { "@learn-rig/store": WORKSPACE },
    });
    expect(checkDependencies(graph, rules)[0]?.message).toContain("(no workspace packages)");
  });

  it.each(["devDependencies", "peerDependencies"] as const)(
    "checks %s as well as dependencies",
    (field) => {
      const graph = withManifest(allowedGraph(), "@learn-rig/runner", {
        [field]: { "@learn-rig/store": WORKSPACE },
      });
      const violations = checkDependencies(graph, rules);
      expect(violations).toHaveLength(1);
      expect(violations[0]?.match).toBe(`${field}: @learn-rig/store`);
    },
  );

  it("ignores registry (non-workspace) dependencies", () => {
    const graph = withManifest(allowedGraph(), "@learn-rig/runner", {
      dependencies: { "@learn-rig/contract": WORKSPACE, execa: "^10.0.0", zod: "^4.0.0" },
    });
    expect(checkDependencies(graph, rules)).toEqual([]);
  });

  it("reports a workspace package that has no rules entry", () => {
    const graph = [...allowedGraph(), ws("@learn-rig/extra")];
    const violations = checkDependencies(graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.match).toBe("@learn-rig/extra");
    expect(violations[0]?.message).toContain("has no entry");
  });

  it("reports a rules entry naming a package that does not exist", () => {
    const graph = allowedGraph().filter((manifest) => manifest.name !== "@learn-rig/ui");
    const violations = checkDependencies(
      graph.map((manifest) =>
        manifest.name === "@learn-rig/web"
          ? { ...manifest, dependencies: { "@learn-rig/contract": WORKSPACE } }
          : manifest,
      ),
      rules,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.file).toBe("scripts/checks/config/dependency-rules.json");
    expect(violations[0]?.match).toBe("@learn-rig/ui");
  });

  it("reports the line of the offending dependency when manifest text is given", () => {
    const text = [
      "{",
      '  "name": "@learn-rig/server",',
      '  "dependencies": {',
      '    "@learn-rig/runner": "workspace:*"',
      "  }",
      "}",
    ].join("\r\n");
    const graph = withManifest(allowedGraph(), "@learn-rig/server", {
      dependencies: { "@learn-rig/runner": WORKSPACE },
      text,
    });
    expect(checkDependencies(graph, rules)[0]?.line).toBe(4);
  });

  it("reports every violation, not just the first", () => {
    let graph = withManifest(allowedGraph(), "@learn-rig/server", {
      dependencies: { "@learn-rig/runner": WORKSPACE, "@learn-rig/ui": WORKSPACE },
    });
    graph = withManifest(graph, "@learn-rig/store", {
      devDependencies: { "@learn-rig/runner": WORKSPACE },
    });
    expect(checkDependencies(graph, rules)).toHaveLength(3);
  });

  it("rejects malformed rules at load time", () => {
    expect(() => dependencyRulesSchema.parse({ allowed: { a: "b" } })).toThrow();
  });
});
