import { Heading, ThemeProvider } from "@learn-rig/ui";

/**
 * Root component of the learn-rig shell. Placeholder until FEAT-009 adds the real views and
 * passes the learner's stored theme and calm-mode settings.
 */
export function App() {
  return (
    <ThemeProvider theme="system" calm={false}>
      <main className="min-h-screen bg-surface p-8">
        <Heading level={1}>learn-rig</Heading>
      </main>
    </ThemeProvider>
  );
}
