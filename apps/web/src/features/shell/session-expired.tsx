import { Heading } from "@learn-rig/ui";
import { SESSION_EXPIRED } from "../../api/token.js";

export function SessionExpired() {
  return (
    <main className="min-h-screen space-y-3 bg-surface p-8">
      <Heading level={1}>{SESSION_EXPIRED}</Heading>
    </main>
  );
}
