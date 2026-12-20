import { Button, Text } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { questionsKey, useGenerateQuestions, useJob } from "../../api/queries.js";
import { practiceCopy } from "../../copy/practice.js";
import { JobTracker } from "../rig-home/job-tracker.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";

/** Starts a `quiz` job for one layer and refreshes its questions when the job succeeds. */
export function GenerateQuestions({
  rig,
  node,
  level,
}: {
  rig: AvailableRig;
  node: string;
  level: string;
}) {
  const client = useQueryClient();
  const generate = useGenerateQuestions(rig.uuid, node, level);
  const [jobId, setJobId] = useState<string>();
  const job = useJob(jobId);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={
          generate.isPending || job.data?.status === "queued" || job.data?.status === "running"
        }
        onClick={() => generate.mutate(undefined, { onSuccess: ({ id }) => setJobId(id) })}
      >
        {practiceCopy.addPractice}
      </Button>
      <Text tone="muted">{practiceCopy.costHint}</Text>
      {generate.error && <ErrorView error={generate.error} />}
      {jobId && (
        <JobTracker
          query={job}
          rig={rig}
          onFinished={(status) => {
            if (status !== "succeeded") return;
            void client.invalidateQueries({ queryKey: questionsKey(rig.uuid, node, level) });
            void client.invalidateQueries({ queryKey: ["node", rig.uuid, node] });
          }}
        />
      )}
    </div>
  );
}
