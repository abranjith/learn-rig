import { Heading } from "@learn-rig/ui";
import { cli } from "../../copy/cli.js";
import { SESSION_EXPIRED, shell } from "../../copy/shell.js";

export function SessionExpired() {
  return (
    <main className="min-h-screen space-y-3 bg-surface p-8">
      <Heading level={1}>{SESSION_EXPIRED}</Heading>
      <p>
        {shell.openLink} <code>{cli.serve}</code>.
      </p>
    </main>
  );
}
