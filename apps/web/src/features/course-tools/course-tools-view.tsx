import { type RigDetail, ulidSchema } from "@learn-rig/contract";
import { Heading } from "@learn-rig/ui";
import { Link, useSearchParams } from "react-router";
import { jobPending, useJob } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { toolsCopy as copy } from "../../copy/course-tools.js";
import * as paths from "../../routes/paths.js";
import { CourseShell, unavailable } from "../course/course-shell.js";
import { OpsPanel } from "../jobs/ops-panel.js";
import { RecentJobs } from "../jobs/recent-jobs.js";
import { ApprovalPanel } from "./approval-panel.js";
import { FlagsPanel } from "./flags-panel.js";
import { JobTracker } from "./job-tracker.js";
import { OutlineList } from "./outline-list.js";
import { PhasePlan } from "./phase-plan.js";
import { ProblemsPanel } from "./problems-panel.js";
export function CourseToolsView() {
  return <CourseShell tools>{(rig) => <Tools rig={rig} />}</CourseShell>;
}
function Tools({ rig }: { rig: RigDetail }) {
  const [params, setParams] = useSearchParams();
  const jobId = ulidSchema.safeParse(params.get("job")).data;
  const job = useJob(jobId);
  const available = rig.availability === "available";
  return (
    <>
      <header className="space-y-2">
        <Heading level={1}>{courseCopy.tools}</Heading>
        <p className="text-fg-muted">{copy.intro}</p>
        <Link className="underline" to={paths.course(rig.uuid)}>
          {copy.back}
        </Link>
      </header>
      {available ? (
        <section className="space-y-4">
          <Heading level={2}>{copy.outline}</Heading>
          <ApprovalPanel
            rig={rig}
            busy={Boolean(jobId) && (job.isPending || jobPending(job.data?.status))}
            onStarted={(id) => setParams({ job: id })}
          />
          <OutlineList rig={rig} />
        </section>
      ) : (
        <p>{unavailable[rig.availability]}</p>
      )}
      {jobId && (
        <section className="space-y-3">
          <Heading level={2}>{copy.tracked}</Heading>
          <JobTracker rig={rig} query={job} />
        </section>
      )}
      <OpsPanel rig={rig} tracked={job.data} />
      {available && (
        <>
          <PhasePlan phases={rig.phases} />
          <FlagsPanel rig={rig} />
        </>
      )}
      {(rig.problems.errors + rig.problems.warnings > 0 || rig.problems.sample.length > 0) && (
        <section className="space-y-3">
          <Heading level={2}>{copy.problems}</Heading>
          <ProblemsPanel problems={rig.problems} alwaysOpen={!available} />
        </section>
      )}
      <RecentJobs rig={rig.uuid} />
    </>
  );
}
