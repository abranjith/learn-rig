import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FIXTURES, type TempRig } from "./temp-repo.js";

/** The waiting update of `fixtures/updates/aws-mini.yaml`, to append to aws-mini's curriculum. */
export const UPDATE = readFileSync(
  join(FIXTURES, "..", "updates", "aws-mini.yaml"),
  "utf8",
).replaceAll("\r\n", "\n");

/** Files of aws-mini with the waiting update, on Rig Contract 1.4. */
export function withUpdate(
  files: Readonly<Record<string, string>>,
  update: string = UPDATE,
): Record<string, string> {
  return {
    ...files,
    "curriculum.yaml": `${files["curriculum.yaml"]}${update}`,
    "rig.yaml": (files["rig.yaml"] ?? "").replace(/^contract: .*$/m, "contract: ^1.4.0"),
  };
}

/** Commits the waiting update to a copy of aws-mini. */
export async function commitUpdate(temp: TempRig, update: string = UPDATE): Promise<void> {
  const path = (name: string) => join(temp.rigDir, name);
  const files = withUpdate(
    {
      "curriculum.yaml": await readFile(path("curriculum.yaml"), "utf8"),
      "rig.yaml": await readFile(path("rig.yaml"), "utf8"),
    },
    update,
  );
  for (const [name, text] of Object.entries(files)) await writeFile(path(name), text);
  await temp.git("commit", "-qam", "add a waiting update");
}
