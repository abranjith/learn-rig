import { ApiError } from "./client.js";

const messages = new Map([
  ["not_found", "That item could not be found."],
  ["rig_unavailable", "This rig is unavailable. Check its rig home for details."],
  ["ambiguous_rig", "More than one rig has that ID. Open it from the library."],
  ["layer_missing", "This level isn't written yet."],
  ["rig_busy", "This rig already has a job running. Try again when it finishes."],
  ["too_many_jobs", "Too many jobs are running. Try again when one finishes."],
  ["not_a_repository", "The rig folder is outside a Git repository."],
  ["git_failed", "Git could not read this job's changes."],
  ["invalid_request", "Check your input and try again."],
  ["duplicate_uuid", "A rig with this identity already exists."],
  ["not_registered", "This rig was discovered automatically and cannot be removed here."],
  ["stale_content", "This content has changed. Reload it before reporting an issue."],
  ["already_dismissed", "This issue has already been dismissed."],
  ["question_flagged", "You reported this question, so it is set aside until the rig changes."],
  ["already_answered", "You already answered this question. Reset the questions to try again."],
  ["nothing_to_replay", "This layer needs at least two available questions."],
  ["replay_not_found", "This session expired. Start again."],
  ["nothing_due", "Nothing is due for review right now."],
  ["run_finished", "This review session has ended. Start a new one from Today."],
  ["already_rated", "You already rated this card in this session."],
  ["internal", "The server could not complete the request. Try again."],
]);

export function describeApiError(error: unknown): string {
  return (
    (error instanceof ApiError && messages.get(error.code)) || "Something went wrong. Try again."
  );
}
