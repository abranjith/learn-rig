import { layerResponseSchema } from "@learn-rig/contract";
import type { fixture } from "./fixture.js";
import { headers } from "./fixture.js";

type Context = Awaited<ReturnType<typeof fixture>>;

/** Local noon on a fixed day, so learning days never straddle `day_starts_at_hour`. */
export const NOON = new Date(2026, 11, 16, 12).getTime();
export const DAY = 24 * 3_600_000;
export const rigPath = "/api/rigs/aws-mini";

/** Request helpers for practice, progress and review tests against the paper rig. */
export function practiceClient(context: () => Context) {
  const get = (path: string) => context().app.request(path, { headers });
  const post = (path: string, body?: unknown) =>
    context().app.request(path, {
      method: "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const layer = (node: string, level: string) => `${rigPath}/nodes/${node}/layers/${level}`;
  return {
    get,
    post,
    async json<T = unknown>(response: Response | Promise<Response>): Promise<T> {
      return (await (await response).json()) as T;
    },
    async read(node = "vpc-basics", level = "L0") {
      const response = await get(layer(node, level));
      const { contentHash } = layerResponseSchema.parse(await response.json());
      return post(`${layer(node, level)}/read`, { contentHash });
    },
    answer(itemId: string, choice: string[], node = "vpc-basics", level = "L0") {
      return post(`${layer(node, level)}/questions/answers`, { itemId, choice });
    },
  };
}
