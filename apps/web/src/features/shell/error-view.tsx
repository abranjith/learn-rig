import { Button, Heading, Text } from "@learn-rig/ui";
import { describeApiError } from "../../api/errors.js";
import { shellCopy } from "../../copy/shell.js";

export function ErrorView({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <Text>{describeApiError(error)}</Text>
      {retry && (
        <Button variant="outline" onClick={retry}>
          {shellCopy.retry}
        </Button>
      )}
    </div>
  );
}

export function RouteError() {
  return (
    <section className="space-y-3">
      <Heading level={1}>{shellCopy.somethingWentWrong}</Heading>
      <Button onClick={() => window.location.reload()}>{shellCopy.reload}</Button>
    </section>
  );
}
