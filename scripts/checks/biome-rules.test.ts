import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const biomeConfig = fileURLToPath(new URL("../../biome.json", import.meta.url));
const biomeEntry = fileURLToPath(
  new URL("../../node_modules/@biomejs/biome/bin/biome", import.meta.url),
);

let sandbox = "";
let probeCount = 0;

beforeAll(async () => {
  // A scratch folder holding only a copy of the repository's biome.json, so the probes
  // exercise the real rules and overrides without writing into the source tree.
  sandbox = await mkdtemp(join(tmpdir(), "learn-rig-biome-"));
  await copyFile(biomeConfig, join(sandbox, "biome.json"));
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

/** Lints `source` as if it lived at `path` (relative to the repository root). */
async function lintAs(path: string, source: string) {
  probeCount += 1;
  const relative = path.replace(/(\.[a-z]+)$/, `-${probeCount}$1`);
  const file = join(sandbox, relative);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, source);
  const result = await execa(
    process.execPath,
    [biomeEntry, "lint", "--colors=off", "--vcs-enabled=false", relative],
    { cwd: sandbox, reject: false },
  );
  return { failed: result.exitCode !== 0, output: `${result.stdout}\n${result.stderr}` };
}

describe("Biome restricted imports (plan §8)", { timeout: 30_000 }, () => {
  it.each([
    "apps/web/src/probe.tsx",
    "apps/server/src/probe.ts",
    "packages/ui/src/components/probe.tsx",
  ])("restricts xterm imports in %s", async (path) => {
    const result = await lintAs(
      path,
      'import { Terminal } from "@xterm/xterm";\nexport { Terminal };\n',
    );
    expect(result.failed).toBe(true);
    expect(result.output).toContain("features/jobs/terminal");
  });

  it("allows xterm only inside the terminal implementation folder", async () => {
    const result = await lintAs(
      "apps/web/src/features/jobs/terminal/probe.tsx",
      'import { Terminal } from "@xterm/xterm";\nexport { Terminal };\n',
    );
    expect(result.failed).toBe(false);
  });
  it.each([
    ['import { Home } from "lucide-react";', "lucide-react"],
    ['import { Dialog } from "radix-ui";', "radix-ui"],
    ['import * as Dialog from "@radix-ui/react-dialog";', "@radix-ui"],
  ])("rejects %s in apps/web", async (source, name) => {
    const result = await lintAs("apps/web/src/probe.tsx", `${source}\nexport { };\n`);
    expect(result.failed).toBe(true);
    expect(result.output).toContain("@learn-rig/ui");
    expect(result.output).toContain(name);
  });

  it("allows the same icon import inside the ui icon registry", async () => {
    const result = await lintAs(
      "packages/ui/src/icons/probe.tsx",
      'import { Home } from "lucide-react";\nexport { Home };\n',
    );
    expect(result.failed).toBe(false);
  });

  it.each([
    "packages/ui/src/patterns/probe.tsx",
    "packages/ui/src/components/probe.tsx",
    "packages/ui/src/probe.tsx",
  ])("rejects lucide-react in %s (outside src/icons)", async (path) => {
    const result = await lintAs(path, 'import { Home } from "lucide-react";\nexport { Home };\n');
    expect(result.failed).toBe(true);
    expect(result.output).toContain("<Icon name=");
  });

  it.each([
    ['import { Dialog } from "radix-ui";', "packages/ui/src/patterns/probe.tsx"],
    ['import * as Dialog from "@radix-ui/react-dialog";', "packages/ui/src/patterns/probe.tsx"],
    ['import { Dialog } from "radix-ui";', "packages/ui/src/icons/probe.tsx"],
  ])("rejects %s in %s (outside src/components)", async (source, path) => {
    const result = await lintAs(path, `${source}\nexport { Dialog };\n`);
    expect(result.failed).toBe(true);
    expect(result.output).toContain("src/components");
  });

  it("allows radix-ui inside src/components", async () => {
    const result = await lintAs(
      "packages/ui/src/components/probe.tsx",
      'import { Dialog } from "radix-ui";\nexport { Dialog };\n',
    );
    expect(result.failed).toBe(false);
  });

  it.each(["packages/ui/src/components/probe.ts", "packages/ui/src/icons/probe.ts"])(
    "still rejects child_process in %s",
    async (path) => {
      const result = await lintAs(
        path,
        'import { exec } from "node:child_process";\nexport { exec };\n',
      );
      expect(result.failed).toBe(true);
    },
  );

  it("still rejects child_process inside packages/ui", async () => {
    const result = await lintAs(
      "packages/ui/src/patterns/probe.ts",
      'import { exec } from "node:child_process";\nexport { exec };\n',
    );
    expect(result.failed).toBe(true);
  });

  it.each(["apps/web/src/probe.ts", "packages/runner/src/probe.ts", "scripts/probe.ts"])(
    "rejects child_process in %s",
    async (path) => {
      for (const specifier of ["node:child_process", "child_process"]) {
        const result = await lintAs(
          path,
          `import { exec } from "${specifier}";\nexport { exec };\n`,
        );
        expect(result.failed).toBe(true);
        expect(result.output).toContain("execa");
      }
    },
  );

  it("allows execa", async () => {
    const result = await lintAs(
      "packages/runner/src/probe.ts",
      'import { execa } from "execa";\nexport { execa };\n',
    );
    expect(result.failed).toBe(false);
  });
});
