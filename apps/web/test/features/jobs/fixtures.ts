import type { Job } from "@learn-rig/contract";
import { rig } from "../../support/fake-api.js";

export const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
export function jobFixture(overrides: Partial<Job> = {}): Job {
  return {
    id,
    op: "review",
    opVersion: "1",
    origin: "shell",
    rigId: rig.id,
    rigUuid: rig.uuid,
    args: {},
    status: "succeeded",
    decision: null,
    decidedAt: null,
    revertJobId: null,
    parentJobId: null,
    exitCode: 0,
    startedAt: 10,
    endedAt: 20,
    createdAt: 5,
    updatedAt: 20,
    commits: [],
    ...overrides,
  };
}
