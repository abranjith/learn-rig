import { matchPath, type RouteObject, replace } from "react-router";

const redirects = [
  ["/rigs/:course", "/courses/:course"],
  ["/rigs/:course/nodes/:topic/:depth?", "/courses/:course/topics/:topic/:depth?"],
  ["/rigs/:course/nodes/:topic/:depth/replay", "/courses/:course/topics/:topic/:depth/replay"],
  ["/rigs/:course/arena/:id?", "/courses/:course/challenges/:id?"],
  ["/rigs/:course/collection", "/courses/:course/stickers"],
  ["/today", "/review"],
  ["/profile", "/journey"],
  ["/jobs/:id?", "/activity/:id?"],
] as const;
export function legacyTarget(pathname: string, search = "", hash = "") {
  for (const [path, target] of redirects) {
    if (!matchPath(path, pathname)) continue;
    // Copy the original encoded segments, including escaped slashes.
    const parts = pathname.split("/");
    const segments = target.split("/").map((segment, index) => {
      if (!segment.startsWith(":")) return segment;
      const value = parts[index];
      return segment.startsWith(":depth") ? value?.replace(/^L(?=\d+$)/, "") : value;
    });
    return (
      segments.join("/").replace(/\/$/, "") +
      search.replace(/([?&])rig(?==|&|$)/g, "$1course") +
      hash
    );
  }
  return undefined;
}
export const legacyRoutes: RouteObject[] = redirects.map(([path]) => ({
  path,
  loader: ({ url, request }) => {
    // React Router preserves the fragment on url, while request keeps the raw query.
    const target = legacyTarget(url.pathname, new URL(request.url).search, url.hash);
    if (!target) throw new Response(null, { status: 404 });
    return replace(target);
  },
}));
