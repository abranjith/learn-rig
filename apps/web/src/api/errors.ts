import { fallback, messages } from "../copy/errors.js";
import { ApiError } from "./client.js";

export function describeApiError(error: unknown): string {
  return (error instanceof ApiError && messages.get(error.code)) || fallback;
}
