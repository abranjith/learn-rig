import type { Diagnostic, DocPath } from "./diagnostics.js";
import type { LayerBody } from "./markdown/layer.js";
import type { OverlayBody } from "./markdown/overlay.js";
import type { CalibrationFileContent } from "./schemas/calibration.js";
import type { Curriculum } from "./schemas/curriculum.js";
import type { LayerFrontMatter, OverlayFrontMatter } from "./schemas/front-matter.js";
import type { Manifest } from "./schemas/manifest.js";
import type { PracticeItemEnvelope } from "./schemas/practice.js";
import type { ProposalFrontMatter } from "./schemas/proposal.js";
import type { ResearchNotes } from "./schemas/research.js";
import type { PlannedSource, SiteRequest, SourceRecord } from "./schemas/sources.js";
import type { ResearchField } from "./version.js";

/** A layer file, parsed. Hashes and counts are computed by the loader, never stored. */
export interface Layer extends LayerBody {
  readonly file: string;
  /** The node folder it lives in. */
  readonly folder: string;
  /** Depth level index (0 = L0), from the file name. */
  readonly level: number;
  /** Undefined when the front matter is missing or invalid (a diagnostic says why). */
  readonly meta: LayerFrontMatter | undefined;
  readonly contentHash: string;
  readonly beatCount: number;
  readonly uncitedBeatCount: number;
}

/** A bridge overlay entry file, parsed. */
export interface OverlayEntry extends OverlayBody {
  readonly file: string;
  readonly folder: string;
  /** The bridge id, from the file name. */
  readonly bridge: string;
  readonly meta: OverlayFrontMatter | undefined;
  readonly contentHash: string;
}

/** A practice item with where it was found. */
export interface PracticeItem extends PracticeItemEnvelope {
  readonly file: string;
  readonly folder: string;
  /** Position in the file's `items` list. */
  readonly index: number;
  /** Hash of `{kind, payload}`. */
  readonly contentHash: string;
  /** From the kind; false when the kind is unknown. */
  readonly reviewable: boolean;
  /** Whether the payload passed the kind's schema. */
  readonly payloadValid: boolean;
}

/** A source record with where it was found. */
export interface SourceEntry extends SourceRecord {
  readonly file: string;
  readonly folder: string;
  readonly index: number;
}

/** A planned source with where it was found. */
export interface PlannedEntry extends PlannedSource {
  readonly file: string;
  readonly index: number;
}

/** A site request with where it was found. */
export type RequestEntry = SiteRequest & { readonly file: string; readonly index: number };

/** Everything found in one `nodes/<folder>/` folder. */
export interface NodeContent {
  readonly folder: string;
  readonly layers: readonly Layer[];
  readonly overlays: readonly OverlayEntry[];
  readonly practice: readonly PracticeItem[];
  readonly sources: readonly SourceEntry[];
  /** Sources the topic's lessons should use; never citations. */
  readonly planned: readonly PlannedEntry[];
  readonly requests: readonly RequestEntry[];
}

export interface KindProposal {
  readonly file: string;
  readonly meta: ProposalFrontMatter | undefined;
  /** Level-2 headings of the body. */
  readonly headings: readonly string[];
}

/** A `calibration/<name>.yaml` file that parsed (FEAT-012). */
export interface CalibrationFile extends CalibrationFileContent {
  readonly file: string;
}

/** A loaded rig: typed content plus what gates need to report lines. */
export interface Rig {
  readonly manifest: Manifest;
  /** Undefined when `curriculum.yaml` is missing or invalid. */
  readonly curriculum: Curriculum | undefined;
  /** Node folders by folder name. */
  readonly content: ReadonlyMap<string, NodeContent>;
  readonly proposals: readonly KindProposal[];
  /** Hand-graded sample answers for `rig grade --calibrate`; never shown to learners. */
  readonly calibration: readonly CalibrationFile[];
  /** `research.yaml`; undefined when it is missing or invalid. */
  readonly research?: ResearchNotes | undefined;
  /** Additions of Rig Contract 1.3 the rig's files use, also when empty or invalid. */
  readonly researchFields: ReadonlySet<ResearchField>;
  /** Every rig-relative file path the reader listed. */
  readonly files: readonly string[];
  /** Line of a path inside a YAML file (`rig.yaml`, `curriculum.yaml`, `practice.yaml`, …). */
  readonly locate: (file: string, path: DocPath) => number | undefined;
}

/** Whether this learn-rig can use the rig (feeds `rig.availability` in FEAT-008). */
export type Compatibility = "compatible" | "incompatible" | "unknown";

export interface LoadResult {
  /** Undefined only when the manifest cannot be read, parsed or is incompatible. */
  readonly rig: Rig | undefined;
  readonly compatibility: Compatibility;
  readonly diagnostics: readonly Diagnostic[];
}
