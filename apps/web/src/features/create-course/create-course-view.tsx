import { Button, Heading, Skeleton, Text } from "@learn-rig/ui";
import { useNewRigOptions } from "../../api/queries.js";
import { createCopy as copy } from "../../copy/create.js";
import { ErrorView } from "../shell/error-view.js";
import { CourseForm } from "./course-form.js";

/** The form for a new course, or why it can't be filled in now. */
export function CreateCourseView() {
  const options = useNewRigOptions();
  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl space-y-6">
      <Heading level={1}>{copy.title}</Heading>
      {options.data ? (
        options.data.library.state === "missing" ? (
          <section className="space-y-3">
            <Heading level={2}>{copy.library.title}</Heading>
            <Text>{copy.library.text}</Text>
            <Text>
              {copy.library.folder}: <code className="break-all">{options.data.library.path}</code>
            </Text>
            <Button disabled={options.isFetching} onClick={() => void options.refetch()}>
              {copy.library.tryAgain}
            </Button>
          </section>
        ) : (
          <CourseForm options={options.data} />
        )
      ) : options.isError ? (
        <ErrorView error={options.error} retry={() => void options.refetch()} />
      ) : (
        <Skeleton className="h-96" aria-label={copy.loading} />
      )}
    </div>
  );
}
