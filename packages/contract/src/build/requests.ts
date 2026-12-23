import type { Rig } from "../model.js";
import { blockedSites, siteAllowed } from "../plan/sites.js";

export function lessonRequests(rig: Rig, track?: string) {
  const policy = { domains: rig.manifest.sourcePolicy.web.domains, blocked: blockedSites(rig) };
  return (rig.curriculum?.tracks ?? [])
    .filter((t) => !t.retired && (!track || track === t.id))
    .flatMap((t) =>
      t.nodes
        .filter((n) => !n.retired)
        .flatMap(({ id: node }) => {
          const content = rig.content.get(node);
          return (content?.requests ?? []).map((request) => {
            const { depth, reason } = request;
            const target = "site" in request ? { site: request.site } : { page: request.page };
            const answered =
              "site" in request
                ? siteAllowed(request.site, policy)
                : !!content?.planned.some(
                    ({ via }) => via.type === "web" && via.url === request.page,
                  );
            return { node, depth, reason, ...target, answered };
          });
        }),
    );
}
