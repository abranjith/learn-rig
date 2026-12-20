import { settingsSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fixture, headers } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => {
  context = await fixture();
});
afterEach(async () => {
  await context.close();
});

const read = async () =>
  settingsSchema.parse(await (await context.app.request("/api/settings", { headers })).json());
const patch = (body: unknown) =>
  context.app.request("/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) });

it("starts lessons in scroll mode", async () => {
  expect((await read()).lessonMode).toBe("scroll");
});

it("saves the lesson mode and leaves the other settings alone", async () => {
  const before = await read();
  const response = await patch({ lessonMode: "step" });
  expect(response.status).toBe(200);
  expect(settingsSchema.parse(await response.json()).lessonMode).toBe("step");
  expect(await read()).toEqual({ ...before, lessonMode: "step" });
  expect((await patch({ calmMode: true })).status).toBe(200);
  expect((await read()).lessonMode).toBe("step");
});

it("rejects an unknown lesson mode and changes nothing", async () => {
  const response = await patch({ lessonMode: "fast" });
  expect(response.status).toBe(422);
  expect((await read()).lessonMode).toBe("scroll");
});
