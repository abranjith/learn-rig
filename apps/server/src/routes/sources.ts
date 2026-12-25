import { addSourceFolderRequestSchema, type NewRigSource } from "@learn-rig/contract";
import {
  type AddedSourceFolder,
  addSourceFolder,
  type Clock,
  type HomeContext,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody } from "../errors.js";

type Refusal = Exclude<AddedSourceFolder["status"], "added" | "already_added">;

const REFUSALS: Record<Refusal, readonly [409 | 422, string, string, "id" | "path"]> = {
  not_absolute: [422, "source_folder_incomplete", "Give the full path of a local folder", "path"],
  missing: [422, "source_folder_missing", "This folder can't be found", "path"],
  not_a_folder: [422, "source_folder_file", "This is not a folder", "path"],
  too_wide: [
    422,
    "source_folder_too_wide",
    "This folder is a whole drive or holds learn-rig's own files",
    "path",
  ],
  id_taken: [409, "source_id_taken", "Another source has this name", "id"],
};

/** Adds a folder of the learner's own. Its path never leaves the server again. */
export function mountSourceRoutes(app: Hono, home: HomeContext, clock: Clock): void {
  app.post("/api/sources", async (c) => {
    const request = await jsonBody(c, addSourceFolderRequestSchema);
    const { status } = await addSourceFolder(home, request, clock);
    if (status !== "added" && status !== "already_added") {
      const [code, name, message, path] = REFUSALS[status];
      throw new ApiError(code, name, message, [{ path, message }]);
    }
    const source: NewRigSource = { id: request.id, type: "local" };
    return c.json(source, status === "added" ? 201 : 200);
  });
}
