import { Text } from "@learn-rig/ui";

/** Root component of the learn-rig shell. Placeholder until FEAT-009 adds the real views. */
export function App() {
  return (
    <main className="min-h-screen bg-surface p-8">
      <Text as="h1" className="text-2xl font-semibold">
        learn-rig
      </Text>
    </main>
  );
}
