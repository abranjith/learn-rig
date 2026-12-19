import { ulidSchema } from "@learn-rig/contract";
import {
  AccentScope,
  Badge,
  Heading,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { jobPending, rigQuery, useJob } from "../../api/queries.js";
import { ArenaCard } from "../arena/arena-card.js";
import { CollectionCard } from "../collection/collection-card.js";
import { OpsPanel } from "../jobs/ops-panel.js";
import { RecentJobs } from "../jobs/recent-jobs.js";
import { ErrorView } from "../shell/error-view.js";
import { ApprovalPanel } from "./approval-panel.js";
import { BridgeSelect } from "./bridge-select.js";
import { FlagsPanel } from "./flags-panel.js";
import { JobTracker } from "./job-tracker.js";
import { PhasePlan } from "./phase-plan.js";
import { ProblemsPanel } from "./problems-panel.js";
import { TopicList } from "./topic-list.js";

const unavailable = {
  invalid: "Some of this rig's files are invalid.",
  incompatible: "This rig was written for a different contract version.",
  missing: "The rig folder could not be found.",
  unregistered: "This rig was removed from the library.",
};
const ConceptMap = lazy(async () => ({
  default: (await import("../map/concept-map.js")).ConceptMap,
}));

export function RigHomeView() {
  const { rig = "" } = useParams();
  const { hash } = useLocation();
  const query = useQuery(rigQuery(rig));
  const [params, setParams] = useSearchParams();
  const jobId = ulidSchema.safeParse(params.get("job")).data;
  const job = useJob(jobId);
  const [tab, setTab] = useState<string>();
  const [mapFailed, setMapFailed] = useState(false);
  const showTopics = useCallback(() => {
    setMapFailed(true);
    setTab("topics");
  }, []);
  if (query.isPending) return <Skeleton className="h-40" aria-label="Loading rig" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <section className="space-y-3">
          <Heading level={1}>Rig not found</Heading>
          <Link className="underline" to="/">
            Library
          </Link>
        </section>
      );
    }
    return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  }
  const detail = query.data;
  return (
    <AccentScope accent={detail.accent}>
      <section className="space-y-6">
        <div className="space-y-2">
          <Heading level={1}>{detail.title}</Heading>
          <Text tone="muted">{detail.id}</Text>
          {detail.availability === "available" && (
            <div className="flex flex-wrap items-center gap-2">
              {(detail.hasPendingChangeSet || detail.curriculum.status === "proposed") && (
                <Badge tone="yellow">
                  {detail.hasPendingChangeSet ? "changes pending" : detail.curriculum.status}
                </Badge>
              )}
              <Text as="span" size="sm">
                {detail.manifest.mentor.name}
              </Text>
            </div>
          )}
        </div>
        {detail.availability !== "available" ? (
          <>
            <Text>{unavailable[detail.availability]}</Text>
            <ProblemsPanel problems={detail.problems} alwaysOpen />
            <OpsPanel rig={detail} />
          </>
        ) : (
          <>
            <BridgeSelect rig={detail.uuid} bridges={detail.manifest.bridges} />
            <ProblemsPanel problems={detail.problems} />
            <ApprovalPanel
              rig={detail}
              busy={Boolean(jobId) && (job.isPending || jobPending(job.data?.status))}
              onStarted={(id) =>
                setParams((previous) => {
                  const next = new URLSearchParams(previous);
                  next.set("job", id);
                  return next;
                })
              }
            />
            {jobId && <JobTracker query={job} rig={detail} />}
            {mapFailed && (
              <Text role="status">The map could not be drawn. Use the topic list below.</Text>
            )}
            <Tabs
              value={
                tab ??
                (detail.curriculum.status === "proposed" || hash.startsWith("#track-")
                  ? "topics"
                  : "map")
              }
              onValueChange={setTab}
            >
              <TabsList aria-label="Curriculum views">
                <TabsTrigger value="map" disabled={mapFailed}>
                  Map
                </TabsTrigger>
                <TabsTrigger value="topics">Topics</TabsTrigger>
              </TabsList>
              <TabsContent value="map">
                <Suspense fallback={<Skeleton className="h-128" aria-label="Loading map" />}>
                  <ConceptMap rig={detail} onFallback={showTopics} />
                </Suspense>
              </TabsContent>
              <TabsContent value="topics">
                <TopicList rig={detail} />
              </TabsContent>
            </Tabs>
            <ArenaCard rig={detail.uuid} />
            <CollectionCard rig={detail.uuid} />
            <PhasePlan phases={detail.phases} />
            <OpsPanel rig={detail} tracked={job.data} />
            <FlagsPanel rig={detail} />
          </>
        )}
        <RecentJobs rig={detail.uuid} />
      </section>
    </AccentScope>
  );
}
