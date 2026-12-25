import {
  type AddSourceFolderRequest,
  type AnswerRequest,
  type AnswerResult,
  answerResultSchema,
  arenaSchema,
  type BuildRequestArgs,
  type BuildSummary,
  buildListSchema,
  buildRequestArgsSchema,
  buildSummarySchema,
  type FlagGroup,
  type FlagRequest,
  type FollowUpAnswers,
  flagDismissalSchema,
  flagListSchema,
  flagSchema,
  folderPickerResultSchema,
  type JobRequest,
  jobChangesSchema,
  jobListSchema,
  jobSchema,
  layerReadResultSchema,
  layerResponseSchema,
  type NewRigOptions,
  type NewRigRequest,
  newRigOptionsSchema,
  newRigSourceSchema,
  nodeDetailSchema,
  type OpenWebNamesRequest,
  openWebSchema,
  type PlanResponse,
  planResponseSchema,
  profileSchema,
  type QuestionDraw,
  questionDrawSchema,
  type RatingRequest,
  type ReviewRunRequest,
  type RigDetail,
  type RigSummary,
  ratingResultSchema,
  replayAnswerResultSchema,
  replayStartSchema,
  resetResultSchema,
  reviewRunSchema,
  rigDetailSchema,
  rigListSchema,
  rigMasterySchema,
  rigRegistrationSchema,
  rigSummarySchema,
  runSummarySchema,
  type Settings,
  type SettingsPatch,
  scenarioDetailSchema,
  searchResultSchema,
  settingsSchema,
  submissionSchema,
  todaySchema,
} from "@learn-rig/contract";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ApiError, apiFetch } from "./client.js";

export const rigListKey = ["rigs"] as const;
export const settingsKey = ["settings"] as const;
export const newRigOptionsKey = ["new-rig-options"] as const;
const settingsPatchKey = ["settings", "patch"] as const;

export function createQueryClient(onExpired: () => void) {
  function onError(error: Error) {
    if (error instanceof ApiError && error.status === 401) onExpired();
  }
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
      },
    },
  });
}

export function useRigs() {
  return useQuery({
    queryKey: rigListKey,
    queryFn: ({ signal }) => apiFetch("/api/rigs", rigListSchema, { signal }),
  });
}

export function jsonRequest(method: "POST" | "PATCH", body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export function useRegisterRig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (path: string) =>
      apiFetch("/api/rigs", rigRegistrationSchema, jsonRequest("POST", { path })),
    onSuccess: () => client.invalidateQueries({ queryKey: rigListKey }),
  });
}

export function useUnregisterRig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (uuid: string) =>
      apiFetch(`/api/rigs/${encodeURIComponent(uuid)}`, rigSummarySchema, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: rigListKey }),
  });
}

/** What the form for a new course needs. A source added in a terminal shows up on focus. */
export function useNewRigOptions() {
  return useQuery({
    queryKey: newRigOptionsKey,
    queryFn: ({ signal }) => apiFetch("/api/new-rig-options", newRigOptionsSchema, { signal }),
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });
}

/** Opens the system's folder window. Aborting closes it. */
export function usePickFolder() {
  return useMutation({
    mutationFn: (signal: AbortSignal) =>
      apiFetch("/api/folder-picker", folderPickerResultSchema, { method: "POST", signal }),
  });
}

/** Adds a folder of the learner's own, which the form can then offer. */
export function useAddSourceFolder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: AddSourceFolderRequest) =>
      apiFetch("/api/sources", newRigSourceSchema, jsonRequest("POST", request)),
    onSuccess: async (source) => {
      // An answer from before the folder was added would take it away again.
      await client.cancelQueries({ queryKey: newRigOptionsKey });
      client.setQueryData<NewRigOptions>(
        newRigOptionsKey,
        (options) =>
          options && {
            ...options,
            sources: [...options.sources.filter(({ id }) => id !== source.id), source].sort(
              (a, b) => (a.id < b.id ? -1 : 1),
            ),
          },
      );
    },
    // The names in use can have changed since the form opened.
    onError: () => client.invalidateQueries({ queryKey: newRigOptionsKey }),
  });
}

export function useCreateCourse() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: NewRigRequest) =>
      apiFetch("/api/rigs/new", jobSchema, jsonRequest("POST", request)),
    onSuccess: (job) => {
      client.setQueryData(["job", job.id], job);
      void client.invalidateQueries({ queryKey: ["jobs"] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status !== 401)
        void client.invalidateQueries({ queryKey: newRigOptionsKey });
    },
  });
}

/** Courses that are being created now, also from a terminal. */
export function useRunningCreations() {
  return useQuery({
    queryKey: ["jobs", "creations"],
    queryFn: ({ signal }) =>
      apiFetch(`/api/jobs?${new URLSearchParams({ op: "new", limit: "20" })}`, jobListSchema, {
        signal,
      }),
    select: (jobs) => jobs.filter(({ status }) => jobPending(status)),
    refetchInterval: ({ state }) =>
      state.data?.some(({ status }) => jobPending(status)) ? 2000 : false,
    refetchOnWindowFocus: "always",
  });
}

export function rigQuery(rig: string) {
  return queryOptions({
    queryKey: ["rig", rig],
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}`, rigDetailSchema, { signal }),
  });
}

export const planKey = (rig: string) => ["plan", rig] as const;

/** A course's plan. While a build runs or waits, its parts and state are asked for again. */
export function usePlan(rig: string) {
  return useQuery<PlanResponse>({
    queryKey: planKey(rig),
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/plan`, planResponseSchema, { signal }),
    refetchInterval: ({ state: { data } }) =>
      data?.build && isBuildActive(data.build) ? 5000 : false,
  });
}

/** The names a search for this request could use, while there is a request. */
export function useOpenWebNames(rig: string, request: OpenWebNamesRequest | undefined) {
  return useQuery({
    queryKey: ["open-web-names", rig, request],
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/open-web-names`, openWebSchema, {
        ...jsonRequest("POST", request),
        signal,
      }),
    enabled: request !== undefined,
    // The learner agrees to this list, so it is always the newest one.
    staleTime: 0,
    gcTime: 0,
  });
}

function nodeApiPath(rig: string, node: string) {
  return `/api/rigs/${encodeURIComponent(rig)}/nodes/${encodeURIComponent(node)}`;
}

export function useNode(rig: string, node: string) {
  return useQuery({
    queryKey: ["node", rig, node],
    queryFn: ({ signal }) => apiFetch(nodeApiPath(rig, node), nodeDetailSchema, { signal }),
  });
}

export function useLayer(rig: string, node: string, level: string) {
  return useQuery({
    queryKey: ["layer", rig, node, level],
    queryFn: ({ signal }) =>
      apiFetch(
        `${nodeApiPath(rig, node)}/layers/${encodeURIComponent(level)}`,
        layerResponseSchema,
        { signal },
      ),
  });
}

export function useSettings() {
  return useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => apiFetch("/api/settings", settingsSchema, { signal }),
  });
}

export function useSettingsValue(data: Settings | undefined) {
  const patches = useMutationState({
    filters: { mutationKey: settingsPatchKey, status: "pending" },
    select: (mutation) => mutation.state.variables as SettingsPatch,
  });
  return patches.reduce<Settings | undefined>(
    (current, patch) =>
      current && {
        theme: patch.theme ?? current.theme,
        calmMode: patch.calmMode ?? current.calmMode,
        dayStartsAtHour: patch.dayStartsAtHour ?? current.dayStartsAtHour,
        lessonMode: patch.lessonMode ?? current.lessonMode,
        rigs: { ...current.rigs, ...patch.rigs },
      },
    data,
  );
}

export function usePatchSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: settingsPatchKey,
    scope: { id: "settings" },
    mutationFn: (patch: SettingsPatch) =>
      apiFetch("/api/settings", settingsSchema, jsonRequest("PATCH", patch)),
    onSuccess(data, patch) {
      client.setQueryData(settingsKey, data);
      void client.invalidateQueries({ queryKey: settingsKey });
      if (patch.rigs) {
        const rigs = new Set(Object.keys(patch.rigs));
        void client.invalidateQueries({
          predicate: ({ queryKey: [type, rig] }) =>
            type === "layer" && typeof rig === "string" && rigs.has(rig),
        });
      }
    },
  });
}

export function jobPending(status: string | undefined) {
  return status === "queued" || status === "running";
}

const COURSE_KEYS = new Set<unknown>(["rig", "plan", "node", "layer", "arena", "mastery"]);

/** Refetches what is shown of one course, however the page names it, after it was written to. */
export function invalidateCourse(client: QueryClient, uuid: string) {
  const names = new Set<unknown>([uuid]);
  for (const { uuid: id, id: name } of client.getQueryData<{ rigs: readonly RigSummary[] }>(
    rigListKey,
  )?.rigs ?? [])
    if (id === uuid) names.add(name);
  for (const [, detail] of client.getQueriesData<RigDetail>({ queryKey: ["rig"] }))
    if (detail?.uuid === uuid) names.add(detail.id);
  return Promise.all([
    client.invalidateQueries({
      predicate: ({ queryKey: [type, course] }) => COURSE_KEYS.has(type) && names.has(course),
    }),
    client.invalidateQueries({ queryKey: rigListKey }),
    client.invalidateQueries({ queryKey: ["search"] }),
  ]);
}

/** Resolves once what is on the page is up to date. */
export function invalidateJobContent(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["rig"] }),
    client.invalidateQueries({ queryKey: ["plan"] }),
    client.invalidateQueries({ queryKey: rigListKey }),
    client.invalidateQueries({ queryKey: ["search"] }),
  ]);
}

export function useJobs({
  rig,
  limit = 20,
  before,
}: {
  rig?: string | undefined;
  limit?: number;
  before?: string;
} = {}) {
  return useInfiniteQuery({
    queryKey: ["jobs", rig ?? "all"],
    initialPageParam: before,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ limit: String(limit) });
      if (rig) query.set("rig", rig);
      if (pageParam) query.set("before", pageParam);
      return apiFetch(`/api/jobs?${query}`, jobListSchema, { signal });
    },
    getNextPageParam: (page) => (page.length === limit ? page.at(-1)?.id : undefined),
    refetchInterval: ({ state }) =>
      state.data?.pages.some((page) => page.some(({ status }) => jobPending(status)))
        ? 2000
        : false,
    refetchOnWindowFocus: "always",
  });
}

export function useJob(id: string | undefined) {
  return useQuery({
    queryKey: ["job", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) =>
      apiFetch(`/api/jobs/${encodeURIComponent(id ?? "")}`, jobSchema, { signal }),
    refetchInterval: (query) => (jobPending(query.state.data?.status) ? 1000 : false),
  });
}

export function useStartJob() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: Exclude<JobRequest, { op: "revert" }>) =>
      apiFetch("/api/jobs", jobSchema, jsonRequest("POST", request)),
    onSuccess: (job) => {
      client.setQueryData(["job", job.id], job);
      void client.invalidateQueries({ queryKey: ["jobs"] });
    },
  });
}

export function useRecentJobs(rig: string) {
  return useQuery({
    queryKey: ["jobs", rig, "recent"],
    queryFn: ({ signal }) =>
      apiFetch(`/api/jobs?${new URLSearchParams({ rig, limit: "5" })}`, jobListSchema, { signal }),
    refetchInterval: ({ state }) =>
      state.data?.some(({ status }) => jobPending(status)) ? 2000 : false,
    refetchOnWindowFocus: "always",
  });
}

/** The newest check or rewrite of a course's sources; null when there was none. */
export function useNewestRefresh(rig: string, enabled: boolean) {
  return useQuery({
    queryKey: ["jobs", rig, "refresh"],
    enabled,
    queryFn: ({ signal }) =>
      apiFetch(
        `/api/jobs?${new URLSearchParams({ rig, op: "refresh", limit: "1" })}`,
        jobListSchema,
        { signal },
      ),
    select: (jobs) => jobs[0],
  });
}

export async function fetchChildJobs(parent: string, signal: AbortSignal) {
  const query = new URLSearchParams({ parent, limit: "100" });
  return (await apiFetch(`/api/jobs?${query}`, jobListSchema, { signal })).toReversed();
}

/** The jobs inside another one, in the order they ran. */
export function useChildJobs(
  parent: string,
  { enabled, live }: { enabled: boolean; live: boolean },
) {
  return useQuery({
    queryKey: ["jobs", "parent", parent],
    enabled,
    queryFn: ({ signal }) => fetchChildJobs(parent, signal),
    refetchInterval: live ? 3000 : false,
  });
}

// ---------------------------------------------------------------------------------------------
// Builds (FEAT-027)

export const activeBuildsKey = ["builds", "active"] as const;

export const isBuildActive = ({ state }: Pick<BuildSummary, "state">) =>
  state === "running" || state === "waiting";

/** The builds that run, wait or are paused. Asked for in the background too, for notifications. */
export function useActiveBuilds() {
  return useQuery({
    queryKey: activeBuildsKey,
    queryFn: ({ signal }) => apiFetch("/api/builds/active", buildListSchema, { signal }),
    refetchInterval: ({ state: { data } }) =>
      data?.some(({ state }) => state === "running")
        ? 3000
        : data?.some(({ state }) => state === "waiting")
          ? 15_000
          : 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always",
  });
}

/** The newest build of a course, also when it has ended, and the options it was started with. */
export function useCourseBuild(uuid: string): {
  build: BuildSummary | undefined;
  args: BuildRequestArgs;
} {
  const active = useActiveBuilds().data?.find(({ rig }) => rig === uuid);
  const newest = useQuery({
    queryKey: ["jobs", uuid, "build"],
    queryFn: ({ signal }) =>
      apiFetch(
        `/api/jobs?${new URLSearchParams({ rig: uuid, op: "build", limit: "1" })}`,
        jobListSchema,
        { signal },
      ),
  }).data?.[0];
  const { pauseAfterPart, maxTotalUsd } = newest?.args ?? {};
  return {
    build: active ?? newest?.build,
    args: buildRequestArgsSchema.safeParse({ pauseAfterPart, maxTotalUsd }).data ?? {},
  };
}

export function useStartBuild() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: { rig: string; args: BuildRequestArgs; flags?: { gitInit: true } }) =>
      apiFetch("/api/jobs", jobSchema, jsonRequest("POST", { op: "build", ...request })),
    onSuccess: (job) => {
      client.setQueryData(["job", job.id], job);
      void client.invalidateQueries({ queryKey: ["jobs"] });
      return Promise.all([
        client.invalidateQueries({ queryKey: activeBuildsKey }),
        client.invalidateQueries({ queryKey: ["plan"] }),
      ]);
    },
  });
}

function useBuildControl<T extends { id: string }>(
  request: (input: T) => { path: string; body: unknown },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, body } = request(input);
      return apiFetch(
        `/api/builds/${encodeURIComponent(input.id)}/${path}`,
        buildSummarySchema,
        jsonRequest("POST", body),
      );
    },
    onSuccess: (build) => {
      client.setQueryData<BuildSummary[]>(activeBuildsKey, (builds) =>
        builds
          ?.map((item) => (item.id === build.id ? build : item))
          .filter(({ dismissed }) => !dismissed),
      );
    },
    onSettled: (_build, _error, { id }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: activeBuildsKey }),
        client.invalidateQueries({ queryKey: ["jobs"] }),
        client.invalidateQueries({ queryKey: ["job", id] }),
        client.invalidateQueries({ queryKey: ["plan"] }),
      ]),
  });
}

export const usePauseAfterPart = () =>
  useBuildControl(({ enabled }: { id: string; enabled: boolean }) => ({
    path: "pause-after-part",
    body: { enabled },
  }));
export const useDismissBuild = () =>
  useBuildControl((_build: { id: string }) => ({ path: "dismiss", body: {} }));

export function useCancelJob() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/jobs/${encodeURIComponent(id)}/cancel`, jobSchema, jsonRequest("POST", {})),
    onSuccess: (job) => client.setQueryData(["job", job.id], job),
  });
}

export function useJobChanges(
  id: string,
  { enabled, commitCount }: { enabled: boolean; commitCount: number },
) {
  const client = useQueryClient();
  const previous = useRef(commitCount);
  useEffect(() => {
    if (enabled && previous.current !== commitCount)
      void client.invalidateQueries({ queryKey: ["job-changes", id] });
    previous.current = commitCount;
  }, [client, id, enabled, commitCount]);
  return useQuery({
    queryKey: ["job-changes", id],
    enabled,
    queryFn: ({ signal }) =>
      apiFetch(`/api/jobs/${encodeURIComponent(id)}/changes`, jobChangesSchema, { signal }),
  });
}

function useJobDecision(action: "ack" | "revert") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/jobs/${encodeURIComponent(id)}/${action}`, jobSchema, jsonRequest("POST", {})),
    onSuccess: (job) => {
      client.setQueryData(["job", job.id], job);
      void client.invalidateQueries({ queryKey: ["jobs"] });
    },
    onError: (error, id) => {
      if (error instanceof ApiError && error.code === "not_pending") {
        void client.invalidateQueries({ queryKey: ["job", id] });
        void client.invalidateQueries({ queryKey: ["jobs"] });
      }
    },
  });
}

export const useAckJob = () => useJobDecision("ack");
export const useRevertJob = () => useJobDecision("revert");

export function useRecordFlag(rig: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (data: FlagRequest) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/flags`, flagSchema, jsonRequest("POST", data)),
    onSuccess: () => client.invalidateQueries({ queryKey: ["flags", rig] }),
  });
}

export function useFlags(rig: string) {
  return useQuery({
    queryKey: ["flags", rig],
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/flags`, flagListSchema, { signal }),
  });
}

export function useDismissFlag(rig: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/flags/${id}`, flagDismissalSchema, {
        method: "DELETE",
      }),
    onSuccess: ({ id }) => {
      client.setQueryData<FlagGroup[]>(["flags", rig], (groups) =>
        groups
          ?.map((group) => ({
            ...group,
            flags: group.flags.filter((flag) => flag.id !== id),
          }))
          .filter(({ flags }) => flags.length),
      );
      void client.invalidateQueries({ queryKey: ["questions"] });
      void client.invalidateQueries({ queryKey: todayKey });
      return client.invalidateQueries({ queryKey: ["flags", rig] });
    },
  });
}

export function useSearch(query: string) {
  return useQuery({
    queryKey: ["search", query],
    enabled: query.length >= 2,
    queryFn: ({ signal }) =>
      apiFetch(`/api/search?${new URLSearchParams({ q: query })}`, searchResultSchema, { signal }),
  });
}

// ---------------------------------------------------------------------------------------------
// Practice and progress (FEAT-010)

function layerApiPath(rig: string, node: string, level: string) {
  return `${nodeApiPath(rig, node)}/layers/${encodeURIComponent(level)}`;
}

export const questionsKey = (rig: string, node: string, level: string) =>
  ["questions", rig, node, level] as const;
export const masteryKey = (rig: string) => ["mastery", rig] as const;
export const todayKey = ["today"] as const;
export const profileKey = ["profile"] as const;

/** Refreshes everything derived from the ledger after the learner makes progress. */
export function invalidateProgress(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["mastery"] }),
    client.invalidateQueries({ queryKey: ["arena"] }),
    client.invalidateQueries({ queryKey: todayKey }),
    client.invalidateQueries({ queryKey: profileKey }),
  ]);
}

export function useQuestions(rig: string, node: string, level: string, enabled = true) {
  return useQuery({
    queryKey: questionsKey(rig, node, level),
    enabled,
    queryFn: ({ signal }) =>
      apiFetch(`${layerApiPath(rig, node, level)}/questions`, questionDrawSchema, { signal }),
  });
}

export function useRecordLayerRead(rig: string, node: string, level: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (contentHash: string) =>
      apiFetch(
        `${layerApiPath(rig, node, level)}/read`,
        layerReadResultSchema,
        jsonRequest("POST", { contentHash }),
      ),
    retry: 1,
    onSuccess: ({ recorded }) => (recorded ? invalidateProgress(client) : undefined),
  });
}

/** Marks one drawn question answered in place, so the drawn pair does not reshuffle. */
function markAnswered(draw: QuestionDraw | undefined, choice: string[], result: AnswerResult) {
  if (!draw) return draw;
  const was = draw.items.find(({ itemId }) => itemId === result.itemId);
  return {
    ...draw,
    unansweredCount: draw.unansweredCount - (was?.status === "unanswered" ? 1 : 0),
    answeredCount: draw.answeredCount + (was?.status === "unanswered" ? 1 : 0),
    items: draw.items.map((item) =>
      item.itemId === result.itemId
        ? {
            ...item,
            status: "answered" as const,
            last: {
              choice,
              correct: result.correct,
              correctIds: result.correctIds,
              explanation: result.explanation,
            },
          }
        : item,
    ),
  };
}

export function useAnswer(rig: string, node: string, level: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: AnswerRequest) =>
      apiFetch(
        `${layerApiPath(rig, node, level)}/questions/answers`,
        answerResultSchema,
        jsonRequest("POST", request),
      ),
    onSuccess(result, { choice }) {
      client.setQueryData<QuestionDraw>(questionsKey(rig, node, level), (draw) =>
        markAnswered(draw, choice, result),
      );
      return invalidateProgress(client);
    },
    onError: () => client.invalidateQueries({ queryKey: questionsKey(rig, node, level) }),
  });
}

export function useResetQuestions(rig: string, node: string, level: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch(
        `${layerApiPath(rig, node, level)}/questions/reset`,
        resetResultSchema,
        jsonRequest("POST", {}),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: questionsKey(rig, node, level) }),
  });
}

export function useGenerateQuestions(rig: string, node: string, level: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (count?: number) =>
      apiFetch(
        `${layerApiPath(rig, node, level)}/questions/generate`,
        jobSchema,
        jsonRequest("POST", count === undefined ? {} : { count }),
      ),
    onSuccess: (job) => client.setQueryData(["job", job.id], job),
  });
}

export const arenaKey = (rig: string) => ["arena", rig] as const;

/** The rig's bosses and scenarios with the learner's status (FEAT-012). */
export function useArena(rig: string, enabled = true) {
  return useQuery({
    queryKey: arenaKey(rig),
    enabled,
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/arena`, arenaSchema, { signal }),
  });
}

export const scenarioKey = (rig: string, id: string) => ["scenario", rig, id] as const;
export const submissionKey = (rig: string, id: number) => ["submission", rig, id] as const;

function arenaApi(rig: string) {
  return `/api/rigs/${encodeURIComponent(rig)}`;
}

export function useScenario(rig: string, id: string) {
  return useQuery({
    queryKey: scenarioKey(rig, id),
    queryFn: ({ signal }) =>
      apiFetch(`${arenaApi(rig)}/scenarios/${encodeURIComponent(id)}`, scenarioDetailSchema, {
        signal,
      }),
  });
}

/** One attempt; polled every 2 s while it is grading (not while the page is hidden). */
export function useSubmission(rig: string, id: number | undefined) {
  return useQuery({
    queryKey: submissionKey(rig, id ?? 0),
    enabled: id !== undefined,
    queryFn: ({ signal }) =>
      apiFetch(`${arenaApi(rig)}/submissions/${id}`, submissionSchema, { signal }),
    refetchInterval: (query) => (query.state.data?.state === "grading" ? 2000 : false),
    refetchIntervalInBackground: false,
  });
}

/** Refreshes what a stored or started grade changes: the arena, the scenario and progress. */
export function invalidateArena(client: QueryClient, rig: string, scenario: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: arenaKey(rig) }),
    client.invalidateQueries({ queryKey: scenarioKey(rig, scenario) }),
    invalidateProgress(client),
  ]);
}

function useArenaWrite<T>(
  rig: string,
  scenario: string,
  request: (input: T) => { path: string; init: RequestInit },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, init } = request(input);
      return apiFetch(`${arenaApi(rig)}${path}`, submissionSchema, init);
    },
    onSuccess: (submission) => {
      client.setQueryData(submissionKey(rig, submission.id), submission);
      void invalidateArena(client, rig, scenario);
    },
  });
}

export function useSubmitAnswer(rig: string, scenario: string) {
  return useArenaWrite(rig, scenario, (sections: Record<string, string>) => ({
    path: `/scenarios/${encodeURIComponent(scenario)}/submissions`,
    init: jsonRequest("POST", { sections }),
  }));
}

export function useAnswerFollowUps(rig: string, scenario: string) {
  return useArenaWrite(rig, scenario, (input: { id: number; answers: FollowUpAnswers }) => ({
    path: `/submissions/${input.id}/followup`,
    init: jsonRequest("POST", { answers: input.answers }),
  }));
}

export function useFinishAttempt(rig: string, scenario: string) {
  return useArenaWrite(rig, scenario, (id: number) => ({
    path: `/submissions/${id}/finish`,
    init: { method: "POST" },
  }));
}

export function useRetryRound(rig: string, scenario: string) {
  return useArenaWrite(rig, scenario, (input: { id: number; round: 1 | 2 }) => ({
    path: `/submissions/${input.id}/rounds/${input.round}/retry`,
    init: { method: "POST" },
  }));
}

export function useMastery(rig: string) {
  return useQuery({
    queryKey: masteryKey(rig),
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}/mastery`, rigMasterySchema, { signal }),
  });
}

export function useToday() {
  return useQuery({
    queryKey: todayKey,
    queryFn: ({ signal }) => apiFetch("/api/today", todaySchema, { signal }),
  });
}

export function useProfile() {
  return useQuery({
    queryKey: profileKey,
    queryFn: ({ signal }) => apiFetch("/api/profile", profileSchema, { signal }),
  });
}

export function useStartReviewRun() {
  return useMutation({
    mutationFn: (request: ReviewRunRequest = {}) =>
      apiFetch("/api/review-runs", reviewRunSchema, jsonRequest("POST", request)),
  });
}

export function useRate(runId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: todayKey });
    },
    mutationFn: (request: RatingRequest) =>
      apiFetch(
        `/api/review-runs/${encodeURIComponent(runId ?? "")}/ratings`,
        ratingResultSchema,
        jsonRequest("POST", request),
      ),
  });
}

export function useFinishRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) =>
      apiFetch(
        `/api/review-runs/${encodeURIComponent(runId)}/finish`,
        runSummarySchema,
        jsonRequest("POST", {}),
      ),
    onSettled: () => invalidateProgress(client),
  });
}

export function useStartReplay(rig: string, node: string, level: string) {
  return useMutation({
    mutationFn: () =>
      apiFetch(
        `${layerApiPath(rig, node, level)}/replays`,
        replayStartSchema,
        jsonRequest("POST", {}),
      ),
  });
}
export function useReplayAnswer(replayId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AnswerRequest) =>
      apiFetch(
        `/api/replays/${encodeURIComponent(replayId)}/answers`,
        replayAnswerResultSchema,
        jsonRequest("POST", body),
      ),
    onSuccess: () => invalidateProgress(client),
  });
}
export function useRefreshQuestions(rig: string, node: string, level: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: questionsKey(rig, node, level) });
}
