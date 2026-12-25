import { Button, Card, Icon, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";

/** Cards due today; nothing when none are. Start review is the ink button only when Continue is not on the page. */
export function ReviewCard({ due, primary }: { due: number; primary: boolean }) {
  if (due === 0) return null;
  return (
    <Card className="gap-3 bg-hl-sky-soft px-6" data-testid="review-card">
      <h2 className="flex items-center gap-2 font-display text-xl font-bold">
        <Icon name="review" size="sm" />
        {homeCopy.reviewCards(due)}
      </h2>
      <Text size="sm" className="text-pretty">
        {homeCopy.reviewHint}
      </Text>
      <div>
        <Button asChild variant={primary ? "primary" : "outline"}>
          <Link to={paths.reviewStart()}>{homeCopy.startReview}</Link>
        </Button>
      </div>
    </Card>
  );
}
