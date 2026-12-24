const encode = encodeURIComponent;
export const home = () => "/";
export const settings = () => "/settings";
export function journey({ course, section }: { course?: string; section?: "stickers" } = {}) {
  return "/journey" + (course ? "?course=" + encode(course) : "") + (section ? "#" + section : "");
}
export const review = () => "/review";
export const course = (id: string, options?: { view?: "map" | "list" }) =>
  `/courses/${encode(id)}${options?.view === "list" ? "?view=list" : ""}`;
export function courseTools(id: string, options?: { job?: string; op?: string }) {
  const search = new URLSearchParams(options).toString();
  return `${course(id)}/tools${search ? `?${search}` : ""}`;
}
/** The form for a new course. Not under `/courses/`, because a course may be called `new`. */
export const createCourse = () => "/create-course";
/** The progress of the task that creates a course. */
export const creation = (job: string) => `${createCourse()}/${encode(job)}`;
/** `job` follows a task that is changing the plan. */
export const coursePlan = (id: string, options?: { job?: string }) =>
  `${course(id)}/plan${options?.job === undefined ? "" : `?job=${encode(options.job)}`}`;
export const topic = (id: string, name: string, depth?: number) =>
  `${course(id)}/topics/${encode(name)}${depth === undefined ? "" : `/${depth}`}`;
/** Contract level IDs stay at the API boundary. */
export const lesson = (id: string, name: string, level?: string) =>
  topic(id, name, level ? Number(level.slice(1)) : undefined);
export const replay = (id: string, name: string, depth: number) =>
  `${topic(id, name, depth)}/replay`;
export const stickers = (id: string) => journey({ course: id, section: "stickers" });
export const challenges = (id: string, boss?: string) =>
  `${course(id)}/challenges${boss ? `?boss=${encode(boss)}` : ""}`;
export function challenge(id: string, name: string, query?: number | Record<string, string>) {
  const search =
    typeof query === "number" ? `attempt=${query}` : new URLSearchParams(query).toString();
  return `${challenges(id)}/${encode(name)}${search ? `?${search}` : ""}`;
}
export function activity(filter?: string | Record<string, string>) {
  const search = new URLSearchParams(
    typeof filter === "string" ? { course: filter } : filter,
  ).toString();
  return `/activity${search ? `?${search}` : ""}`;
}
export const activityTask = (id: string) => `${activity()}/${encode(id)}`;
/** Search results; `type` is left out for the default "all". */
export function search(q?: string, type?: string) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (type && type !== "all") params.set("type", type);
  const query = params.toString();
  return `/search${query ? `?${query}` : ""}`;
}
/** Review, starting a run at once when cards are due. */
export const reviewStart = () => `${review()}?start=1`;
/** Home with the Add a course dialog open. */
export const homeAddCourse = () => `${home()}?add=course`;
/** The "What words mean" section of Settings. */
export const words = () => `${settings()}#words`;
