import { rigListSchema } from "@learn-rig/contract";
import { Heading, Text, ThemeProvider } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "./api/client.js";
import { SESSION_EXPIRED } from "./api/token.js";

/**
 * Root component of the learn-rig shell. Placeholder until FEAT-009 adds the real views and
 * passes the learner's stored theme and calm-mode settings.
 */
export function App() {
  const [connection, setConnection] = useState("Connecting to learn-rig…");
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch("/api/rigs", rigListSchema, { signal: controller.signal }).then(
      ({ rigs }) => {
        if (!controller.signal.aborted) setConnection(`Connected: ${rigs.length} rigs`);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setConnection(
          error instanceof ApiError && error.status === 401
            ? SESSION_EXPIRED
            : "Could not connect to learn-rig.",
        );
      },
    );
    return () => controller.abort();
  }, []);
  return (
    <ThemeProvider theme="system" calm={false}>
      <main className="min-h-screen bg-surface p-8">
        <Heading level={1}>learn-rig</Heading>
        <Text role="status">{connection}</Text>
      </main>
    </ThemeProvider>
  );
}
