import { Heading, Skeleton } from "@learn-rig/ui";
import { createBrowserRouter, type RouteObject, replace } from "react-router";
import { shellCopy } from "./copy/shell.js";
import { HomeView } from "./features/home/home-view.js";
import { RouteError } from "./features/shell/error-view.js";
import { Layout } from "./features/shell/layout.js";
import { legacyRoutes } from "./routes/legacy.js";
import { courseTools } from "./routes/paths.js";

export const routes: RouteObject[] = [
  ...legacyRoutes,
  {
    Component: Layout,
    HydrateFallback: () => (
      <main className="mx-auto max-w-6xl p-8">
        <Skeleton className="h-40" aria-label={shellCopy.loadingPage} />
      </main>
    ),
    children: [
      { index: true, Component: HomeView, ErrorBoundary: RouteError },
      {
        path: "courses/:course",
        loader: ({ request, params }) => {
          const job = new URL(request.url).searchParams.get("job");
          return job ? replace(courseTools(params.course ?? "", { job })) : null;
        },
        lazy: async () => ({
          Component: (await import("./features/course/course-view.js")).CourseView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/tools",
        lazy: async () => ({
          Component: (await import("./features/course-tools/course-tools-view.js")).CourseToolsView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/plan",
        lazy: async () => ({
          Component: (await import("./features/plan/plan-view.js")).PlanView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/challenges",
        lazy: async () => ({
          Component: (await import("./features/arena/arena-view.js")).ArenaView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/challenges/:id",
        lazy: async () => ({
          Component: (await import("./features/arena/scenario-view.js")).ScenarioView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/topics/:topic/:depth/replay",
        lazy: async () => ({
          Component: (await import("./features/replay/replay-view.js")).ReplayView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "courses/:course/topics/:topic/:depth?",
        lazy: async () => ({
          Component: (await import("./features/reader/reader-view.js")).ReaderView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "create-course",
        lazy: async () => ({
          Component: (await import("./features/create-course/create-course-view.js"))
            .CreateCourseView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "create-course/:id",
        lazy: async () => ({
          Component: (await import("./features/create-course/creation-view.js")).CreationView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "activity",
        lazy: async () => ({
          Component: (await import("./features/jobs/jobs-view.js")).JobsView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "activity/:id",
        lazy: async () => ({
          Component: (await import("./features/jobs/job-view.js")).JobView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "review",
        lazy: async () => ({
          Component: (await import("./features/today/today-view.js")).TodayView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "journey",
        lazy: async () => ({
          Component: (await import("./features/journey/journey-view.js")).JourneyView,
        }),
        ErrorBoundary: RouteError,
      },
      {
        path: "search",
        lazy: async () => ({
          Component: (await import("./features/search/search-page.js")).SearchPage,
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
      {
        path: "words",
        lazy: async () => ({
          Component: (await import("./features/words/words-view.js")).WordsView,
        }),
        ErrorBoundary: RouteError,
      },
      { path: "*", Component: () => <Heading level={1}>{shellCopy.pageNotFound}</Heading> },
    ],
  },
];

export function createRouter() {
  return createBrowserRouter(routes);
}
