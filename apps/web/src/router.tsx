import { Heading, Skeleton } from "@learn-rig/ui";
import { createBrowserRouter, type RouteObject } from "react-router";
import { LibraryView } from "./features/library/library-view.js";
import { RouteError } from "./features/shell/error-view.js";
import { Layout } from "./features/shell/layout.js";

export const routes: RouteObject[] = [
  {
    Component: Layout,
    HydrateFallback: () => (
      <main className="mx-auto max-w-6xl p-8">
        <Skeleton className="h-40" aria-label="Loading page" />
      </main>
    ),
    children: [
      { index: true, Component: LibraryView, ErrorBoundary: RouteError },
      {
        path: "rigs/:rig",
        lazy: async () => ({
          Component: (await import("./features/rig-home/rig-home-view.js")).RigHomeView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "rigs/:rig/collection",
        lazy: async () => ({
          Component: (await import("./features/collection/collection-view.js")).CollectionView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "rigs/:rig/arena",
        lazy: async () => ({
          Component: (await import("./features/arena/arena-view.js")).ArenaView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "rigs/:rig/arena/:scenario",
        lazy: async () => ({
          Component: (await import("./features/arena/scenario-view.js")).ScenarioView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "rigs/:rig/nodes/:node/:level/replay",
        lazy: async () => ({
          Component: (await import("./features/replay/replay-view.js")).ReplayView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "rigs/:rig/nodes/:node/:level?",
        lazy: async () => ({
          Component: (await import("./features/reader/reader-view.js")).ReaderView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "jobs",
        lazy: async () => ({
          Component: (await import("./features/jobs/jobs-view.js")).JobsView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "jobs/:id",
        lazy: async () => ({
          Component: (await import("./features/jobs/job-view.js")).JobView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "today",
        lazy: async () => ({
          Component: (await import("./features/today/today-view.js")).TodayView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "profile",
        lazy: async () => ({
          Component: (await import("./features/profile/profile-view.js")).ProfileView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "settings",
        lazy: async () => ({
          Component: (await import("./features/settings/settings-view.js")).SettingsView,
        }),
        ErrorBoundary: RouteError,
      },
      { path: "*", Component: () => <Heading level={1}>Page not found</Heading> },
    ],
  },
];

export function createRouter() {
  return createBrowserRouter(routes);
}
