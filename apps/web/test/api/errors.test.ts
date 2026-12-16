import { expect, it } from "vitest";
import { ApiError } from "../../src/api/client.js";
import { describeApiError } from "../../src/api/errors.js";

it("maps stable error codes to distinct messages", () => {
  const codes = [
    "not_found",
    "rig_unavailable",
    "ambiguous_rig",
    "layer_missing",
    "rig_busy",
    "too_many_jobs",
    "invalid_request",
    "duplicate_uuid",
    "not_registered",
    "stale_content",
    "already_dismissed",
    "internal",
  ];
  const messages = codes.map((code) => describeApiError(new ApiError(400, code, "server message")));
  expect(new Set(messages).size).toBe(codes.length);
  expect(messages).not.toContain(describeApiError(new Error("private details")));
});
