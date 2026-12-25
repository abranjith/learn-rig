import { type RigDetail, ulidSchema } from "@learn-rig/contract";
import { Button, Heading, Skeleton, Text } from "@learn-rig/ui";
import { Link, useSearchParams } from "react-router";
import { useJob, usePlan } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { planCopy as copy } from "../../copy/plan.js";
import * as paths from "../../routes/paths.js";
import { CourseShell, unavailable } from "../course/course-shell.js";
import { PlanContent } from "./plan-content.js";

export function PlanView() {
  return (
    <CourseShell page="plan">
      {(rig) =>
        rig.availability === "available" ? (
          <Plan rig={rig} />
        ) : (
          <>
            <Heading level={1}>{copy.heading(rig.title)}</Heading>
            <Text>{unavailable[rig.availability]}</Text>
            <Link className="underline" to={paths.courseTools(rig.uuid)}>
              {courseCopy.openTools}
            </Link>
          </>
        )
      }
    </CourseShell>
  );
}

function Plan({ rig }: { rig: RigDetail }) {
  const [params, setParams] = useSearchParams();
  const jobId = ulidSchema.safeParse(params.get("job")).data;
  const job = useJob(jobId);
  const plan = usePlan(rig.uuid);
  if (plan.isPending || (jobId && job.isPending))
    return <Skeleton className="h-40" aria-label={copy.loading} />;
  if (!plan.data)
    return (
      <section role="alert" className="space-y-3">
        <Heading level={1}>{copy.heading(rig.title)}</Heading>
        <Text>{copy.loadFailed}</Text>
        <Button variant="outline" onClick={() => void plan.refetch()}>
          {copy.tryAgain}
        </Button>
      </section>
    );
  return (
    <PlanContent
      key={plan.data.rig.uuid}
      response={plan.data}
      job={job.data}
      onTask={(id) =>
        setParams(id === undefined ? {} : { job: id }, { replace: true, preventScrollReset: true })
      }
    />
  );
}
