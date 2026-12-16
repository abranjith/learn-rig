import {
  type FlagGroup,
  type FlagRequest,
  flagDismissalSchema,
  flagListSchema,
  flagSchema,
  type JobRequest,
  jobSchema,
  layerResponseSchema,
  nodeDetailSchema,
  rigDetailSchema,
  rigListSchema,
  rigRegistrationSchema,
  rigSummarySchema,
  type Settings,
  type SettingsPatch,
  searchResultSchema,
  settingsSchema,
} from "@learn-rig/contract";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ApiError, apiFetch } from "./client.js";

export const rigListKey = ["rigs"] as const;
export const settingsKey = ["settings"] as const;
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

export function rigQuery(rig: string) {
  return queryOptions({
    queryKey: ["rig", rig],
    queryFn: ({ signal }) =>
      apiFetch(`/api/rigs/${encodeURIComponent(rig)}`, rigDetailSchema, { signal }),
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
    mutationFn: (request: Extract<JobRequest, { op: "approve" | "revise" }>) =>
      apiFetch("/api/jobs", jobSchema, jsonRequest("POST", request)),
    onSuccess: (job) => client.setQueryData(["job", job.id], job),
  });
}

export function useCancelJob() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/jobs/${encodeURIComponent(id)}/cancel`, jobSchema, jsonRequest("POST", {})),
    onSuccess: (job) => client.setQueryData(["job", job.id], job),
  });
}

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
