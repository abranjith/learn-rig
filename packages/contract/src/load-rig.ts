import semver from "semver";
import type { z } from "zod";
import { type Diagnostic, type DocPath, error, ROOT_FIELD, warning } from "./diagnostics.js";
import { hashLayerBody, hashOverlayBody, hashPracticeItem } from "./hash.js";
import { CONTENT_ID_PATTERN } from "./ids.js";
import { getPracticeKind, KIND_REGISTRY } from "./kinds/registry.js";
import { buildLayerBody } from "./markdown/layer.js";
import { buildOverlayBody } from "./markdown/overlay.js";
import {
  FRONT_MATTER_LINE_OFFSET,
  type MarkdownContext,
  parseMarkdown,
  splitFrontMatter,
  textOf,
} from "./markdown/parse.js";
import type {
  CalibrationFile,
  KindProposal,
  Layer,
  LoadResult,
  NodeContent,
  OverlayEntry,
  PlannedEntry,
  PracticeItem,
  RequestEntry,
  Rig,
  SourceEntry,
} from "./model.js";
import type { RigReader } from "./reader.js";
import { MAX_FILE_BYTES } from "./reader.js";
import { CALIBRATION_DIR, calibrationFileSchema } from "./schemas/calibration.js";
import { type Curriculum, curriculumSchema } from "./schemas/curriculum.js";
import { layerFrontMatterSchema, overlayFrontMatterSchema } from "./schemas/front-matter.js";
import {
  FORBIDDEN_SOURCE_POLICY_KEYS,
  type Manifest,
  manifestSchema,
  SOURCE_POLICY_MESSAGE,
} from "./schemas/manifest.js";
import { practiceFileSchema, practiceItemSchema } from "./schemas/practice.js";
import { proposalFrontMatterSchema } from "./schemas/proposal.js";
import { type ResearchNotes, researchFileSchema } from "./schemas/research.js";
import {
  MAX_PLANNED_SOURCES,
  MAX_SITE_REQUESTS,
  plannedSourceSchema,
  siteRequestSchema,
  sourceRecordSchema,
  sourcesFileSchema,
} from "./schemas/sources.js";
import {
  CONTRACT_VERSION,
  CURRICULUM_FILE,
  RESEARCH_FILE,
  type ResearchField,
  RIG_MANIFEST_FILE,
} from "./version.js";
import { issuesToDiagnostics, type Locator, parseYaml } from "./yaml.js";

type FileKind =
  | { type: "layer"; folder: string; level: number }
  | { type: "overlay"; folder: string; bridge: string }
  | { type: "practice"; folder: string }
  | { type: "sources"; folder: string }
  | { type: "proposal" }
  | { type: "other-node-file"; folder: string }
  | { type: "other-proposal-file" }
  | { type: "calibration" }
  | { type: "other-calibration-file" }
  | { type: "ignored" };

function classify(path: string): FileKind {
  const parts = path.split("/");
  if (parts[0] === "nodes" && parts.length >= 3) {
    const folder = parts[1] ?? "";
    const name = parts.slice(2).join("/");
    const layer = /^L(\d)\.md$/.exec(name);
    if (layer?.[1] !== undefined) {
      return { type: "layer", folder, level: Number(layer[1]) };
    }
    const overlay = /^bridges\/([^/]+)\.md$/.exec(name);
    if (overlay?.[1] !== undefined) {
      return { type: "overlay", folder, bridge: overlay[1] };
    }
    if (name === "practice.yaml") {
      return { type: "practice", folder };
    }
    if (name === "sources.yaml") {
      return { type: "sources", folder };
    }
    return { type: "other-node-file", folder };
  }
  if (parts[0] === "proposals" && parts.length >= 2) {
    return parts.length === 2 && parts[1]?.endsWith(".md")
      ? { type: "proposal" }
      : { type: "other-proposal-file" };
  }
  if (parts[0] === CALIBRATION_DIR && parts.length >= 2) {
    return parts.length === 2 && parts[1]?.endsWith(".yaml")
      ? { type: "calibration" }
      : { type: "other-calibration-file" };
  }
  return { type: "ignored" };
}

/** Walks the raw source policy, reporting and removing keys that name commands, paths or servers. */
function stripForbiddenKeys(
  value: unknown,
  path: DocPath,
  locate: Locator,
  out: Diagnostic[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => stripForbiddenKeys(item, [...path, index], locate, out));
  }
  if (value !== null && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const childPath = [...path, key];
      if (FORBIDDEN_SOURCE_POLICY_KEYS.has(key.toLowerCase())) {
        out.push(
          error(
            "sourcePolicy.forbidden",
            RIG_MANIFEST_FILE,
            childPath.join("."),
            `\`${key}\` is not allowed: ${SOURCE_POLICY_MESSAGE}`,
            locate(childPath),
          ),
        );
      } else {
        clean[key] = stripForbiddenKeys(child, childPath, locate, out);
      }
    }
    return clean;
  }
  return value;
}

interface ManifestResult {
  readonly manifest?: Manifest;
  readonly incompatible: boolean;
  readonly locate?: Locator;
}

function loadManifest(text: string, diagnostics: Diagnostic[]): ManifestResult {
  const { parsed, diagnostics: yamlDiagnostics } = parseYaml(RIG_MANIFEST_FILE, text);
  diagnostics.push(...yamlDiagnostics);
  if (parsed === undefined) {
    return { incompatible: false };
  }
  let raw = parsed.value;
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    const contract = (raw as Record<string, unknown>).contract;
    if (
      typeof contract === "string" &&
      semver.validRange(contract) !== null &&
      !semver.satisfies(CONTRACT_VERSION, contract)
    ) {
      diagnostics.push(
        error(
          "contract.incompatible",
          RIG_MANIFEST_FILE,
          "contract",
          `this rig needs Rig Contract ${contract}; this learn-rig implements ${CONTRACT_VERSION}`,
          parsed.locate(["contract"]),
        ),
      );
      return { incompatible: true, locate: parsed.locate };
    }
    const policy = (raw as Record<string, unknown>).sourcePolicy;
    if (policy !== undefined) {
      raw = {
        ...(raw as Record<string, unknown>),
        sourcePolicy: stripForbiddenKeys(policy, ["sourcePolicy"], parsed.locate, diagnostics),
      };
    }
  }
  const result = manifestSchema.safeParse(raw);
  if (!result.success) {
    diagnostics.push(
      ...issuesToDiagnostics(RIG_MANIFEST_FILE, result.error.issues, parsed.locate, {
        codeFor: (path) => (path[0] === "sourcePolicy" ? "sourcePolicy.forbidden" : undefined),
      }).map((d) =>
        d.code === "sourcePolicy.forbidden"
          ? { ...d, message: `${d.message} (${SOURCE_POLICY_MESSAGE})` }
          : d,
      ),
    );
    return { incompatible: false, locate: parsed.locate };
  }
  return { manifest: result.data, incompatible: false, locate: parsed.locate };
}

/** What `parseManifest` found: the manifest when it is valid, and whether it is compatible. */
export interface ManifestParseResult {
  readonly manifest: Manifest | undefined;
  readonly compatibility: LoadResult["compatibility"];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Parses `rig.yaml` text on its own: the manifest step of `loadRig`, for listing and finding
 * rigs without loading their content.
 */
export function parseManifest(text: string): ManifestParseResult {
  const diagnostics: Diagnostic[] = [];
  const loaded = loadManifest(text, diagnostics);
  return {
    manifest: loaded.manifest,
    compatibility: loaded.incompatible
      ? "incompatible"
      : loaded.manifest === undefined
        ? "unknown"
        : "compatible",
    diagnostics,
  };
}

/** Parses a YAML file and checks it against a schema. */
function loadYamlFile<T>(
  file: string,
  text: string,
  schema: z.ZodType<T>,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): T | undefined {
  const { parsed, diagnostics: yamlDiagnostics } = parseYaml(file, text);
  diagnostics.push(...yamlDiagnostics);
  if (parsed === undefined) {
    return undefined;
  }
  locators.set(file, parsed.locate);
  const result = schema.safeParse(parsed.value);
  if (!result.success) {
    diagnostics.push(...issuesToDiagnostics(file, result.error.issues, parsed.locate));
    return undefined;
  }
  return result.data;
}

/**
 * Loads a calibration file (FEAT-012). Problems are warnings: a bad calibration file never makes
 * a rig unservable; `rig grade --calibrate` treats them as errors.
 */
function loadCalibration(
  file: string,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): CalibrationFile | undefined {
  const found: Diagnostic[] = [];
  const content = loadYamlFile(file, text, calibrationFileSchema, found, locators);
  for (const diagnostic of found) {
    diagnostics.push({
      ...diagnostic,
      severity: "warning",
      code: diagnostic.code.startsWith("calibration.")
        ? diagnostic.code
        : `calibration.${diagnostic.code}`,
    });
  }
  return content === undefined ? undefined : { ...content, file };
}

/** Parses front matter (if any) against a schema; reports problems under `meta`. */
function loadFrontMatter<T>(
  file: string,
  frontMatter: string | undefined,
  unterminated: boolean,
  schema: z.ZodType<T>,
  diagnostics: Diagnostic[],
  codePrefix: string,
  locators: Map<string, Locator>,
): T | undefined {
  if (frontMatter === undefined) {
    diagnostics.push(
      error(
        `${codePrefix}.meta.missing`,
        file,
        "(front matter)",
        unterminated
          ? "the front matter block is not closed with `---`"
          : "the file must start with a YAML front matter block (`---` … `---`) holding its metadata",
        1,
      ),
    );
    return undefined;
  }
  const { parsed, diagnostics: yamlDiagnostics } = parseYaml(file, frontMatter);
  for (const d of yamlDiagnostics) {
    diagnostics.push(d.line === undefined ? d : { ...d, line: d.line + FRONT_MATTER_LINE_OFFSET });
  }
  if (parsed === undefined) {
    return undefined;
  }
  // Gates locate front-matter keys (such as `sources[2]`) through the rig's locator map.
  const locate: Locator = (path) => {
    const line = parsed.locate(path);
    return line === undefined ? undefined : line + FRONT_MATTER_LINE_OFFSET;
  };
  locators.set(file, locate);
  const result = schema.safeParse(parsed.value ?? {});
  if (!result.success) {
    diagnostics.push(
      ...issuesToDiagnostics(file, result.error.issues, locate, {
        code: `${codePrefix}.meta.invalid`,
      }),
    );
    return undefined;
  }
  return result.data;
}

async function loadLayer(
  file: string,
  folder: string,
  level: number,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): Promise<Layer> {
  const split = splitFrontMatter(text);
  const meta = loadFrontMatter(
    file,
    split.frontMatter,
    split.unterminated,
    layerFrontMatterSchema,
    diagnostics,
    "layer",
    locators,
  );
  const ctx: MarkdownContext = {
    file,
    source: split.body,
    lineOffset: split.bodyLineOffset,
    diagnostics,
  };
  const body = buildLayerBody(parseMarkdown(split.body), ctx);
  return {
    ...body,
    file,
    folder,
    level,
    meta,
    contentHash: await hashLayerBody(split.body),
    beatCount: body.beats.length,
    uncitedBeatCount: body.beats.filter((beat) => beat.cite.length === 0).length,
  };
}

async function loadOverlay(
  file: string,
  folder: string,
  bridge: string,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): Promise<OverlayEntry> {
  const split = splitFrontMatter(text);
  const meta = loadFrontMatter(
    file,
    split.frontMatter,
    split.unterminated,
    overlayFrontMatterSchema,
    diagnostics,
    "bridge",
    locators,
  );
  const ctx: MarkdownContext = {
    file,
    source: split.body,
    lineOffset: split.bodyLineOffset,
    diagnostics,
  };
  const body = buildOverlayBody(parseMarkdown(split.body), ctx);
  return { ...body, file, folder, bridge, meta, contentHash: await hashOverlayBody(split.body) };
}

async function loadPractice(
  file: string,
  folder: string,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): Promise<PracticeItem[]> {
  const parsed = loadYamlFile(file, text, practiceFileSchema, diagnostics, locators);
  const locate = locators.get(file);
  if (parsed === undefined || locate === undefined) {
    return [];
  }
  const items: PracticeItem[] = [];
  for (const [index, raw] of parsed.items.entries()) {
    const prefix = ["items", index];
    const envelope = practiceItemSchema.safeParse(raw);
    if (!envelope.success) {
      diagnostics.push(...issuesToDiagnostics(file, envelope.error.issues, locate, { prefix }));
      continue;
    }
    const item = envelope.data;
    const kind = getPracticeKind(item.kind);
    let payloadValid = false;
    if (kind === undefined) {
      diagnostics.push(
        error(
          "practice.kind.unknown",
          file,
          `items[${index}].kind`,
          KIND_REGISTRY.has(item.kind)
            ? `\`${item.kind}\` is a block kind, not a practice kind`
            : `unknown practice kind \`${item.kind}\`; new kinds are added only by reviewed code changes (write a kind proposal)`,
          locate([...prefix, "kind"]),
        ),
      );
    } else {
      const payload = kind.payload.safeParse(item.payload);
      payloadValid = payload.success;
      if (!payload.success) {
        diagnostics.push(
          ...issuesToDiagnostics(file, payload.error.issues, locate, {
            prefix: [...prefix, "payload"],
            code: "practice.payload",
          }),
        );
      }
    }
    items.push({
      ...item,
      file,
      folder,
      index,
      contentHash: await hashPracticeItem(item),
      reviewable: kind?.reviewable ?? false,
      payloadValid,
    });
  }
  return items;
}

interface LoadedSources {
  readonly records: readonly SourceEntry[];
  readonly planned: readonly PlannedEntry[];
  readonly requests: readonly RequestEntry[];
  readonly fields: readonly ResearchField[];
}

/** Checks each entry of an optional list on its own, so a bad one leaves the others loaded. */
function loadEntries<T extends object>(
  list: { readonly file: string; readonly key: "planned" | "requests"; readonly max: number },
  raw: readonly unknown[] | undefined,
  schema: z.ZodType<T>,
  locate: Locator,
  diagnostics: Diagnostic[],
): (T & { file: string; index: number })[] {
  const { file, key, max } = list;
  const out: (T & { file: string; index: number })[] = [];
  if (raw !== undefined && raw.length > max) {
    diagnostics.push(
      error("schema.invalid", file, key, `at most ${max} entries are allowed`, locate([key, max])),
    );
  }
  for (const [index, value] of (raw ?? []).slice(0, max).entries()) {
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      out.push({ ...parsed.data, file, index });
    } else {
      diagnostics.push(
        ...issuesToDiagnostics(file, parsed.error.issues, locate, { prefix: [key, index] }),
      );
    }
  }
  return out;
}

function loadSources(
  file: string,
  folder: string,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): LoadedSources {
  const parsed = loadYamlFile(file, text, sourcesFileSchema, diagnostics, locators);
  const locate = locators.get(file);
  if (parsed === undefined || locate === undefined) {
    return { records: [], planned: [], requests: [], fields: [] };
  }
  const records: SourceEntry[] = [];
  for (const [index, raw] of parsed.records.entries()) {
    const record = sourceRecordSchema.safeParse(raw);
    if (!record.success) {
      diagnostics.push(
        ...issuesToDiagnostics(file, record.error.issues, locate, { prefix: ["records", index] }),
      );
      continue;
    }
    records.push({ ...record.data, file, folder, index });
  }
  return {
    records,
    planned: loadEntries(
      { file, key: "planned", max: MAX_PLANNED_SOURCES },
      parsed.planned,
      plannedSourceSchema,
      locate,
      diagnostics,
    ),
    requests: loadEntries(
      { file, key: "requests", max: MAX_SITE_REQUESTS },
      parsed.requests,
      siteRequestSchema,
      locate,
      diagnostics,
    ),
    fields: (["planned", "requests"] as const).filter((key) => parsed[key] !== undefined),
  };
}

function loadProposal(
  file: string,
  text: string,
  diagnostics: Diagnostic[],
  locators: Map<string, Locator>,
): KindProposal {
  const split = splitFrontMatter(text);
  const meta = loadFrontMatter(
    file,
    split.frontMatter,
    split.unterminated,
    proposalFrontMatterSchema,
    diagnostics,
    "proposal",
    locators,
  );
  const headings: string[] = [];
  for (const node of parseMarkdown(split.body).children) {
    if (node.type === "heading" && node.depth === 2) {
      headings.push(textOf(node));
    }
  }
  return { file, meta, headings };
}

interface MutableContent {
  folder: string;
  layers: Layer[];
  overlays: OverlayEntry[];
  practice: PracticeItem[];
  sources: SourceEntry[];
  planned: PlannedEntry[];
  requests: RequestEntry[];
}

/**
 * Loads a rig through a reader and returns the typed rig plus every problem found while
 * parsing. Never throws on bad content; only reader (I/O) failures propagate. Run
 * `validateRig` on the result for the semantic gates.
 */
export async function loadRig(reader: RigReader): Promise<LoadResult> {
  const listing = await reader.list();
  const diagnostics: Diagnostic[] = [...listing.diagnostics];
  const readable = new Set<string>();
  for (const entry of listing.files) {
    if (entry.size > MAX_FILE_BYTES) {
      diagnostics.push(
        error(
          "file.too-large",
          entry.path,
          ROOT_FIELD,
          `file is ${entry.size} bytes; the limit is ${MAX_FILE_BYTES} bytes`,
        ),
      );
    } else {
      readable.add(entry.path);
    }
  }
  const files = listing.files.map((entry) => entry.path);

  if (!readable.has(RIG_MANIFEST_FILE)) {
    if (!files.includes(RIG_MANIFEST_FILE)) {
      diagnostics.push(
        error(
          "manifest.missing",
          RIG_MANIFEST_FILE,
          ROOT_FIELD,
          `a rig needs a ${RIG_MANIFEST_FILE}`,
        ),
      );
    }
    return { rig: undefined, compatibility: "unknown", diagnostics };
  }
  const loaded = loadManifest(await reader.read(RIG_MANIFEST_FILE), diagnostics);
  if (loaded.incompatible) {
    return { rig: undefined, compatibility: "incompatible", diagnostics };
  }
  if (loaded.manifest === undefined || loaded.locate === undefined) {
    return { rig: undefined, compatibility: "unknown", diagnostics };
  }
  const manifest = loaded.manifest;
  const locators = new Map<string, Locator>([[RIG_MANIFEST_FILE, loaded.locate]]);

  let curriculum: Curriculum | undefined;
  if (readable.has(CURRICULUM_FILE)) {
    curriculum = loadYamlFile(
      CURRICULUM_FILE,
      await reader.read(CURRICULUM_FILE),
      curriculumSchema,
      diagnostics,
      locators,
    );
  } else if (!files.includes(CURRICULUM_FILE)) {
    diagnostics.push(
      error("curriculum.missing", CURRICULUM_FILE, ROOT_FIELD, `a rig needs a ${CURRICULUM_FILE}`),
    );
  }

  const researchFields = new Set<ResearchField>();
  let research: ResearchNotes | undefined;
  if (files.includes(RESEARCH_FILE)) {
    researchFields.add("research");
    if (readable.has(RESEARCH_FILE)) {
      research = loadYamlFile(
        RESEARCH_FILE,
        await reader.read(RESEARCH_FILE),
        researchFileSchema,
        diagnostics,
        locators,
      );
    }
  }

  const content = new Map<string, MutableContent>();
  const folderOf = (folder: string): MutableContent => {
    let entry = content.get(folder);
    if (entry === undefined) {
      entry = {
        folder,
        layers: [],
        overlays: [],
        practice: [],
        sources: [],
        planned: [],
        requests: [],
      };
      content.set(folder, entry);
    }
    return entry;
  };
  const proposals: KindProposal[] = [];
  const calibration: CalibrationFile[] = [];

  for (const path of files) {
    const kind = classify(path);
    if (kind.type === "ignored") {
      continue;
    }
    if (
      kind.type === "other-node-file" ||
      kind.type === "other-proposal-file" ||
      kind.type === "other-calibration-file"
    ) {
      diagnostics.push(
        warning(
          "file.unexpected",
          path,
          ROOT_FIELD,
          "this file is not part of the Rig Contract and is ignored",
        ),
      );
      if (kind.type === "other-node-file") {
        folderOf(kind.folder);
      }
      continue;
    }
    if (!readable.has(path)) {
      continue;
    }
    if (kind.type === "calibration") {
      const file = loadCalibration(path, await reader.read(path), diagnostics, locators);
      if (file !== undefined) {
        calibration.push(file);
      }
      continue;
    }
    if (kind.type !== "proposal" && !CONTENT_ID_PATTERN.test(kind.folder)) {
      diagnostics.push(
        error(
          "node.folder.invalid",
          path,
          ROOT_FIELD,
          `node folder \`${kind.folder}\` is not a valid node id`,
        ),
      );
      continue;
    }
    const text = await reader.read(path);
    switch (kind.type) {
      case "layer":
        folderOf(kind.folder).layers.push(
          await loadLayer(path, kind.folder, kind.level, text, diagnostics, locators),
        );
        break;
      case "overlay":
        folderOf(kind.folder).overlays.push(
          await loadOverlay(path, kind.folder, kind.bridge, text, diagnostics, locators),
        );
        break;
      case "practice":
        folderOf(kind.folder).practice.push(
          ...(await loadPractice(path, kind.folder, text, diagnostics, locators)),
        );
        break;
      case "sources": {
        const folder = folderOf(kind.folder);
        const loadedSources = loadSources(path, kind.folder, text, diagnostics, locators);
        folder.sources.push(...loadedSources.records);
        folder.planned.push(...loadedSources.planned);
        folder.requests.push(...loadedSources.requests);
        for (const field of loadedSources.fields) {
          researchFields.add(field);
        }
        break;
      }
      case "proposal":
        proposals.push(loadProposal(path, text, diagnostics, locators));
        break;
    }
  }

  for (const entry of content.values()) {
    entry.layers.sort((a, b) => a.level - b.level);
    entry.overlays.sort((a, b) => (a.bridge < b.bridge ? -1 : 1));
  }

  let compatibility: LoadResult["compatibility"] = "compatible";
  for (const [id, range] of Object.entries(manifest.kinds)) {
    const kind = KIND_REGISTRY.get(id);
    if (kind !== undefined && !semver.satisfies(kind.version, range)) {
      compatibility = "incompatible";
    }
  }

  const rig: Rig = {
    manifest,
    curriculum,
    content: new Map<string, NodeContent>(content),
    proposals,
    calibration,
    ...(research === undefined ? {} : { research }),
    researchFields,
    files,
    locate: (file, path) => locators.get(file)?.(path),
  };
  return { rig, compatibility, diagnostics };
}
