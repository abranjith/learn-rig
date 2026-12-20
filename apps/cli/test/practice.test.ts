// @module-tag git
import { expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

it("parses quiz and assess arguments through the CLI", async () => {
  const repo = await gitRig();
  const io = { env: repo.env };
  expect((await rig(["quiz", repo.rigDir, "--node", "side-breathing"], io)).code).toBe(2);
  expect(
    (
      await rig(
        ["quiz", repo.rigDir, "--node", "side-breathing", "--level", "L0", "--count", "1.5"],
        io,
      )
    ).code,
  ).toBe(2);
  const cards = await rig(["assess", repo.rigDir, "--what", "cards", "--count", "2"], io);
  expect(cards.code).toBe(2);
  expect(cards.err).toContain("--count applies to scenarios");
}, 60000);
