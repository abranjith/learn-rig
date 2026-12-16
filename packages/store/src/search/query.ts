import type { LearnerDatabase } from "../db/open.js";
import type { SearchDocument } from "../db/schema.js";

export function toFtsQuery(text: string): string | undefined {
  const tokens = text
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 8);
  if (!tokens?.length) return undefined;
  return tokens
    .map((token, i) => `"${token}"${i === tokens.length - 1 && [...token].length >= 2 ? "*" : ""}`)
    .join(" ");
}

type Match = Omit<SearchDocument, "body" | "aliases"> & { rigId: string; snippet: string };
export interface SearchHit extends Omit<Match, "snippet"> {
  snippet: { text: string; highlights: [number, number][] };
}

function parseSnippet(snippet: string): SearchHit["snippet"] {
  let text = "";
  const highlights: [number, number][] = [];
  let start: number | undefined;
  for (const segment of snippet) {
    if (segment === "\u0002") start = text.length;
    else if (segment === "\u0003") {
      if (start !== undefined && start !== text.length) highlights.push([start, text.length]);
      start = undefined;
    } else text += segment;
  }
  return { text, highlights };
}

export function searchIndex(
  { sqlite }: LearnerDatabase,
  options: {
    q: string;
    rigUuid?: string;
    activeBridges: ReadonlyMap<string, string | null>;
    limit: number;
  },
): SearchHit[] {
  const query = toFtsQuery(options.q);
  if (!query || options.limit < 1) return [];
  const params = {
    query,
    limit: Math.min(50, options.limit),
    rig: options.rigUuid ?? null,
    bridges: JSON.stringify([...options.activeBridges]),
    exact: options.q.normalize("NFKC").trim().toLowerCase(),
    begin: "\u0002",
    end: "\u0003",
  };
  const exact = sqlite
    .prepare<typeof params, Match>(`
    SELECT n.rig_uuid AS rigUuid, r.human_id AS rigId, 'node' AS docType,
      n.node_id AS nodeId, NULL AS level, NULL AS bridgeId, n.title, COALESCE(n.summary, '') AS snippet
    FROM idx_node n
    JOIN rig r ON r.uuid = n.rig_uuid
    WHERE r.availability = 'available' AND n.is_retired = 0
      AND (@rig IS NULL OR n.rig_uuid = @rig)
      AND (n.node_id = @exact OR EXISTS (
        SELECT 1 FROM idx_id_alias a WHERE a.rig_uuid = n.rig_uuid AND a.entity = 'node'
          AND a.alias_id = @exact AND a.canonical_id = n.node_id
      ))
    ORDER BY (n.node_id = @exact) DESC, r.human_id, r.uuid, n.node_id
    LIMIT @limit
  `)
    .all(params);
  const matches = sqlite
    .prepare<typeof params, Match>(`
    SELECT r.uuid AS rigUuid, r.human_id AS rigId, s.doc_type AS docType, n.node_id AS nodeId,
      CAST(s.level AS INTEGER) AS level, s.bridge_id AS bridgeId, n.title,
      snippet(idx_search, 6, @begin, @end, '…', 12) AS snippet
    FROM idx_search s
    JOIN rig r ON r.uuid = s.rig_uuid
    JOIN idx_node n ON n.rig_uuid = s.rig_uuid AND n.node_id = s.node_id
    WHERE idx_search MATCH @query AND r.availability = 'available'
      AND (@rig IS NULL OR r.uuid = @rig)
      AND (s.doc_type <> 'bridge_entry' OR EXISTS (
        SELECT 1 FROM json_each(@bridges) b
        WHERE json_extract(b.value, '$[0]') = r.uuid AND json_extract(b.value, '$[1]') = s.bridge_id
      ))
    ORDER BY bm25(idx_search, 0, 0, 0, 0, 0, 10, 1, 5), r.human_id, s.rowid
    LIMIT @limit
  `)
    .all(params);
  const handled = new Set(exact.map(({ rigUuid, nodeId }) => `${rigUuid}/${nodeId}`));
  return [
    ...exact.map(({ snippet, ...row }) => ({ ...row, snippet: { text: snippet, highlights: [] } })),
    ...matches
      .filter((row) => row.docType !== "node" || !handled.has(`${row.rigUuid}/${row.nodeId}`))
      .map(({ snippet, ...row }) => ({ ...row, snippet: parseSnippet(snippet) })),
  ].slice(0, params.limit);
}
