const encode = encodeURIComponent;
export const home = () => "/";
export const settings = () => "/settings";
export const journey = () => "/journey";
export const review = () => "/review";
export const course = (id: string) => `/courses/${encode(id)}`;
export const topic = (id: string, name: string, depth?: number) =>
  `${course(id)}/topics/${encode(name)}${depth === undefined ? "" : `/${depth}`}`;
/** Contract level IDs stay at the API boundary. */
export const lesson = (id: string, name: string, level?: string) =>
  topic(id, name, level ? Number(level.slice(1)) : undefined);
export const replay = (id: string, name: string, depth: number) =>
  `${topic(id, name, depth)}/replay`;
export const stickers = (id: string) => `${course(id)}/stickers`;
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
