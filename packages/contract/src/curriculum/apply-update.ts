import { isMap, isSeq, parse, stringify, type YAMLMap } from "yaml";
import { type Diagnostic, error } from "../diagnostics.js";
import { hostAllowed } from "../gates/source-policy.js";
import { canonicalJson } from "../hash.js";
import type { NodeContent, PlannedEntry, Rig } from "../model.js";
import { blockedSites, siteOf } from "../plan/sites.js";
import type { ChangeSet } from "../schemas/change-set.js";
import { type Curriculum, curriculumSchema } from "../schemas/curriculum.js";
import { type Manifest, manifestSchema } from "../schemas/manifest.js";
import { MAX_LEFT_OUT, type ResearchNotes, researchFileSchema } from "../schemas/research.js";
import { type PlannedSource, plannedSourceSchema } from "../schemas/sources.js";
import { freeId } from "../slug.js";
import {
  CURRICULUM_FILE,
  RESEARCH_FILE,
  type ResearchField,
  RIG_MANIFEST_FILE,
  sourcesPath,
} from "../version.js";
import { appendValues, editYaml, rootOf } from "../yaml-edit.js";
import { applyChangeSet, type ChangeSetRename } from "./apply-change-set.js";

/** The text of the files an update is applied to, as committed. */
export interface UpdateInput {
  readonly rig: Rig;
  readonly curriculumText: string;
  readonly manifestText: string;
  /** `sources.yaml` of a topic, by the id its folder has now. */
  readonly sourcesText: (node: string) => string | undefined;
  readonly researchText?: string | undefined;
}

/** A course after its pending change set (Rig Contract 1.4). */
export interface UpdatedCourse {
  readonly curriculum: string;
  readonly manifest: string;
  /** New `sources.yaml` text by the topic's id after the set. */
  readonly sources: ReadonlyMap<string, string>;
  /** New `research.yaml` text, when the set leaves something out. */
  readonly research?: string;
  readonly renames: readonly ChangeSetRename[];
  /** When there are any, every text above is the input unchanged. */
  readonly diagnostics: readonly Diagnostic[];
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** The topics that aren't removed, by id. */
function activeTopics(curriculum: Curriculum): ReadonlySet<string> {
  return new Set(
    curriculum.tracks
      .filter(({ retired }) => !retired)
      .flatMap(({ nodes }) => nodes.filter(({ retired }) => !retired).map(({ id }) => id)),
  );
}

/** Problems of the set's new parts, reading the changes in order. */
function partProblems(rig: Rig, set: ChangeSet): Diagnostic[] {
  const out: Diagnostic[] = [];
  const parts = new Set(rig.manifest.phases.map(({ id }) => id));
  const chapters = new Map(rig.curriculum?.tracks.map(({ id, retired }) => [id, retired]));
  for (const [index, change] of set.changes.entries()) {
    if (change.type === "add-track") chapters.set(change.track.id, false);
    if (change.type === "retire" && chapters.has(change.id)) chapters.set(change.id, true);
    if (change.type !== "add-phase") continue;
    const { id, args } = change.phase;
    const field = `pendingChangeSet.changes[${index}].phase`;
    const report = (code: string, at: string, message: string, path: (string | number)[]) =>
      out.push(
        error(
          code,
          CURRICULUM_FILE,
          `${field}.${at}`,
          message,
          rig.locate(CURRICULUM_FILE, ["pendingChangeSet", "changes", index, "phase", ...path]),
        ),
      );
    if (parts.has(id)) {
      report("changeSet.phase.taken", "id", `part id \`${id}\` is already used`, ["id"]);
    }
    parts.add(id);
    for (const [t, chapter] of (args.tracks ?? []).entries()) {
      const at = `args.tracks[${t}]`;
      const path = ["args", "tracks", t];
      const retired = chapters.get(chapter);
      if (retired === undefined) {
        const message = `track \`${chapter}\` does not exist at this point in the change set`;
        report("changeSet.apply.unknown", at, message, path);
      } else if (retired) {
        const message = `track \`${chapter}\` is retired and cannot be written`;
        report("changeSet.apply.retired", at, message, path);
      }
    }
  }
  return out;
}

/** Problems of the set's sources and sites, given the outline after its changes. */
function sourceProblems(rig: Rig, set: ChangeSet, after: Curriculum): Diagnostic[] {
  const out: Diagnostic[] = [];
  const report = (code: string, path: (string | number)[], message: string) => {
    const field = path.reduce<string>(
      (text, part) => (typeof part === "number" ? `${text}[${part}]` : `${text}.${part}`),
      "pendingChangeSet",
    );
    const line = rig.locate(CURRICULUM_FILE, ["pendingChangeSet", ...path]);
    out.push(error(code, CURRICULUM_FILE, field, message, line));
  };
  const topics = activeTopics(after);
  const allowed = rig.manifest.sourcePolicy.web.domains;
  const avoided = blockedSites(rig);
  const sites = set.sites ?? [];
  const hosts = new Set<string>();
  const seen = new Set<string>();
  for (const [index, { node, planned }] of (set.sources ?? []).entries()) {
    if (!topics.has(node)) {
      const message = `\`${node}\` is not a topic of the course after these changes`;
      report("changeSet.sources.node", ["sources", index, "node"], message);
    }
    if (seen.has(node)) {
      const message = `the sources of \`${node}\` are listed twice`;
      report("changeSet.sources.duplicate", ["sources", index, "node"], message);
    }
    seen.add(node);
    for (const [at, { via }] of planned.entries()) {
      const host = via.type === "web" ? siteOf(via.url) : undefined;
      if (host === undefined) continue;
      hosts.add(host);
      const path = ["sources", index, "planned", at, "via", "url"];
      if (hostAllowed(host, avoided)) {
        report("changeSet.sites.avoided", path, `the course avoids the site ${host}`);
      } else if (!hostAllowed(host, [...allowed, ...sites])) {
        report("changeSet.sites.missing", path, `${host} is not among the update's \`sites\``);
      }
    }
  }
  for (const [index, site] of sites.entries()) {
    if (hostAllowed(site, avoided)) {
      report("changeSet.sites.avoided", ["sites", index], `the course avoids the site ${site}`);
    } else if (hostAllowed(site, allowed) || sites.indexOf(site) !== index) {
      report("changeSet.sites.unused", ["sites", index], `${site} is already allowed`);
    } else if (![...hosts].some((host) => hostAllowed(host, [site]))) {
      report("changeSet.sites.unused", ["sites", index], `no page of this update is on ${site}`);
    }
  }
  return out;
}

/** Adds the new parts after the last one, and the new sites to the allowed ones. */
function manifestAfter(text: string, rig: Rig, set: ChangeSet): string {
  const parts = set.changes.flatMap((change) =>
    change.type === "add-phase" ? [change.phase] : [],
  );
  const allowed = [...rig.manifest.sourcePolicy.web.domains];
  const sites: string[] = [];
  for (const site of set.sites ?? []) {
    if (!hostAllowed(site, [...allowed, ...sites])) sites.push(site);
  }
  if (parts.length === 0 && sites.length === 0) return text;
  return editYaml(RIG_MANIFEST_FILE, text, (doc) => {
    const root = rootOf(doc, RIG_MANIFEST_FILE);
    if (parts.length > 0) {
      const nodes = parts.map((part) => {
        const node = doc.createNode(plain(part)) as YAMLMap;
        const args = node.get("args", true);
        if (isMap(args)) args.flow = true;
        return node;
      });
      appendValues(doc, root, ["phases"], nodes);
    }
    if (sites.length > 0) {
      appendValues(doc, root, ["sourcePolicy", "web", "domains"], sites, { flow: true });
    }
  });
}

const locatorKey = (via: unknown) => canonicalJson(plain(via));

/**
 * Adds planned sources to a `sources.yaml` after the ones it has, and skips one that is there
 * already. An id that is taken gets a number.
 */
export function mergePlanned(
  file: string,
  text: string | undefined,
  planned: readonly PlannedSource[],
): string {
  return editYaml(file, text ?? "records: []\n", (doc) => {
    const root = rootOf(doc, file);
    const existing = root.get("planned", true);
    const old = isSeq(existing) ? (existing.toJSON() as { id?: string; via?: unknown }[]) : [];
    const ids = new Set(old.flatMap((entry) => (entry?.id === undefined ? [] : [entry.id])));
    const reads = new Set(old.map((entry) => locatorKey(entry?.via ?? null)));
    const added: unknown[] = [];
    for (const source of planned) {
      const key = locatorKey(source.via);
      if (reads.has(key)) continue;
      reads.add(key);
      const id = freeId(source.id, ids);
      ids.add(id);
      added.push(doc.createNode(plain({ ...source, id })));
    }
    if (added.length > 0) appendValues(doc, root, ["planned"], added);
  });
}

/** Appends what the update leaves out, up to the most entries the file holds. */
function researchAfter(rig: Rig, text: string | undefined, set: ChangeSet): string | undefined {
  const old = rig.research?.leftOut ?? [];
  const titles = new Set(old.map(({ title }) => title));
  const added = (set.leftOut ?? [])
    .filter(({ title }) => !titles.has(title))
    .slice(0, MAX_LEFT_OUT - old.length);
  if (added.length === 0) return undefined;
  return editYaml(RESEARCH_FILE, text ?? "", (doc) => {
    const entries = added.map((entry) => doc.createNode(entry));
    appendValues(doc, rootOf(doc, RESEARCH_FILE), ["leftOut"], entries);
  });
}

/**
 * Applies a whole pending change set (Rig Contract 1.4): the outline, new parts, new sites, the
 * planned sources of its topics and what it leaves out. Pure: it reads and returns text. It never
 * throws for a problem in the set; it reports it and leaves every text as it was.
 */
export function applyUpdate(input: UpdateInput): UpdatedCourse {
  const { rig, curriculumText, manifestText, sourcesText, researchText } = input;
  const unchanged = (diagnostics: readonly Diagnostic[]): UpdatedCourse => ({
    curriculum: curriculumText,
    manifest: manifestText,
    sources: new Map(),
    renames: [],
    diagnostics,
  });
  const set = rig.curriculum?.pendingChangeSet;
  if (rig.curriculum === undefined || set === undefined) return unchanged([]);
  const outline = applyChangeSet(curriculumText, rig.curriculum);
  const parts = partProblems(rig, set);
  if (outline.diagnostics.length > 0) return unchanged([...outline.diagnostics, ...parts]);
  const after = curriculumSchema.safeParse(parse(outline.text));
  if (!after.success) {
    // Every piece is checked already, so only the whole can be wrong, such as an empty chapter.
    const messages = after.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    return unchanged([
      ...parts,
      error(
        "changeSet.apply.invalid",
        CURRICULUM_FILE,
        "pendingChangeSet",
        `the outline after these changes is not valid (${messages.join("; ")})`,
        rig.locate(CURRICULUM_FILE, ["pendingChangeSet"]),
      ),
    ]);
  }
  const problems = [...parts, ...sourceProblems(rig, set, after.data)];
  if (problems.length > 0) return unchanged(problems);

  const before = new Map(outline.renames.map(({ from, to }) => [to, from]));
  try {
    const research = researchAfter(rig, researchText, set);
    return {
      curriculum: outline.text,
      manifest: manifestAfter(manifestText, rig, set),
      sources: new Map(
        (set.sources ?? []).map(({ node, planned }) => {
          const text = sourcesText(before.get(node) ?? node);
          return [node, mergePlanned(sourcesPath(node), text, planned)];
        }),
      ),
      ...(research === undefined ? {} : { research }),
      renames: outline.renames,
      diagnostics: [],
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return unchanged([
      error("changeSet.apply.invalid", CURRICULUM_FILE, "pendingChangeSet", message),
    ]);
  }
}

const emptyContent = (folder: string): NodeContent => ({
  folder,
  layers: [],
  overlays: [],
  practice: [],
  sources: [],
  planned: [],
  requests: [],
});

/** The planned sources in a `sources.yaml`, as the loader gives them. */
function plannedIn(file: string, text: string): PlannedEntry[] {
  const { planned = [] } = (parse(text) ?? {}) as { planned?: unknown[] };
  return planned.flatMap((entry, index) => {
    const parsed = plannedSourceSchema.safeParse(entry);
    return parsed.success ? [{ ...parsed.data, file, index }] : [];
  });
}

/**
 * The course as approval would leave it: the outline, parts, sites, planned sources and research
 * notes of `result`, with renamed folders moved. A course whose set doesn't apply comes back as
 * it is.
 */
export function updatedRig(rig: Rig, result: UpdatedCourse): Rig {
  if (result.diagnostics.length > 0) return rig;
  const curriculum = curriculumSchema.parse(parse(result.curriculum));
  const manifest: Manifest = manifestSchema.parse(parse(result.manifest));
  const next = appliedRig(rig, curriculum, result.renames);
  const content = new Map(next.content);
  const files = new Set(rig.files);
  const fields = new Set<ResearchField>(rig.researchFields);
  for (const [node, text] of result.sources) {
    const file = sourcesPath(node);
    const planned = plannedIn(file, text);
    content.set(node, { ...(content.get(node) ?? emptyContent(node)), planned });
    files.add(file);
    if (planned.length > 0) fields.add("planned");
  }
  let research: ResearchNotes | undefined = rig.research;
  if (result.research !== undefined) {
    research = researchFileSchema.parse(parse(result.research));
    files.add(RESEARCH_FILE);
    fields.add("research");
  }
  return {
    ...next,
    manifest,
    content,
    files: [...files],
    researchFields: fields,
    ...(research === undefined ? {} : { research }),
  };
}

/**
 * Applies a loaded course's pending change set without its files, for views that show the course
 * after it. The texts in `result` have no comments and must not be written.
 */
export function previewUpdate(rig: Rig): { readonly after: Rig; readonly result: UpdatedCourse } {
  const text = (value: unknown) => stringify(plain(value ?? {}), { lineWidth: 0 });
  const result = applyUpdate({
    rig,
    curriculumText: text(rig.curriculum),
    manifestText: text(rig.manifest),
    sourcesText: (node) => {
      const planned = (rig.content.get(node)?.planned ?? []).map(
        ({ file: _file, index: _index, ...source }) => source,
      );
      return text(planned.length === 0 ? { records: [] } : { records: [], planned });
    },
    researchText: text(rig.research),
  });
  return { after: updatedRig(rig, result), result };
}

/** The course with another outline, and the folders of renamed topics moved. */
export function appliedRig(
  rig: Rig,
  curriculum: Curriculum,
  renames: readonly ChangeSetRename[],
): Rig {
  const moved = new Map(renames.map((rename) => [rename.from, rename.to]));
  const content = new Map<string, NodeContent>();
  for (const [folder, node] of rig.content) {
    content.set(moved.get(folder) ?? folder, node);
  }
  return { ...rig, curriculum, content };
}
