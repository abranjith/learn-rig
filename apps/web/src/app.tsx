import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { RouterProvider } from "react-router/dom";
import { createQueryClient } from "./api/queries.js";
import { SessionExpired } from "./features/shell/session-expired.js";
import { SettingsProvider } from "./features/shell/settings-provider.js";
import { createRouter } from "./router.js";

export function App({ router }: { router?: ReturnType<typeof createRouter> }) {
  const [expired, setExpired] = useState(false);
  const [client] = useState(() => createQueryClient(() => setExpired(true)));
  const [activeRouter] = useState(() => router ?? createRouter());
  return (
    <QueryClientProvider client={client}>
      <SettingsProvider>
        {expired ? <SessionExpired /> : <RouterProvider router={activeRouter} />}
      </SettingsProvider>
    </QueryClientProvider>
  );
}
