// Rig Contract v1: schemas, kind registry, parsing, hashing and validation gates.
// Browser-safe: Node-only helpers live in `@learn-rig/contract/node`.

export * from "./api/index.js";
export * from "./build/control.js";
export * from "./build/parts.js";
export { lessonRequests } from "./build/requests.js";
export * from "./build/state.js";
export { loggedRequests, type Unwritten, unwrittenLessons } from "./build/unwritten.js";
export { courseWebAccess } from "./build/web-access.js";
export * from "./coverage/applicability.js";
export * from "./coverage/coverage.js";
export * from "./coverage/phases.js";
export * from "./coverage/practice.js";
export {
  type ApplyChangeSetResult,
  applyChangeSet,
  type ChangeSetRename,
} from "./curriculum/apply-change-set.js";
export * from "./curriculum/apply-update.js";
export * from "./curriculum/course-update.js";
export * from "./curriculum/open-web-names.js";
export { curriculumOutline, describeChange } from "./curriculum/outline.js";
export {
  type ChapterDepth,
  deriveParts,
  partCovers,
  type TopicLevels,
  type UpdateScope,
  updateDepths,
  updateResearchScope,
} from "./curriculum/parts.js";
export * from "./curriculum/plan.js";
export * from "./curriculum/planned.js";
export * from "./curriculum/site-requests.js";
export { type UpdatePath, updatePath } from "./curriculum/update-path.js";
export * from "./diagnostics.js";
export { budgetsGate } from "./gates/budgets.js";
export { calibrationGate, scenarioItems } from "./gates/calibration.js";
export { citationsGate } from "./gates/citations.js";
export {
  flattenAliases,
  type Gate,
  type GateContext,
  indexNodes,
  type NodeInfo,
  nodeAliases,
} from "./gates/context.js";
export { idStabilityGate } from "./gates/id-stability.js";
export { kindsGate } from "./gates/kinds.js";
export { layerShapeGate, MAX_BEATS, MIN_BEATS } from "./gates/layer-shape.js";
export { linksGate } from "./gates/links.js";
export { manifestGate, rangeExcludesBefore } from "./gates/manifest.js";
export { plannedGate } from "./gates/planned.js";
export { MIN_FOLLOW_UPS, practiceGate } from "./gates/practice.js";
export { proposalsGate } from "./gates/proposals.js";
export { hostAllowed, sourcePolicyGate } from "./gates/source-policy.js";
export { isSafeRelativePath, sourcesGate } from "./gates/sources.js";
export { structureGate } from "./gates/structure.js";
export { type CheckGradeInput, checkGrade, GRADE_FILE, openProperties } from "./grade/check.js";
export { MIN_QUOTE_CHARS, normalizeQuote, quoteFound } from "./grade/quote.js";
export { type BuildGradeResultInput, buildGradeResult } from "./grade/result.js";
export {
  type PropertyVerdict,
  rubricPropertyIds,
  type ScoredGrade,
  scoreGrade,
} from "./grade/score.js";
export * from "./hash.js";
export * from "./ids.js";
export * from "./kinds/block-kinds.js";
export * from "./kinds/practice-kinds.js";
export * from "./kinds/registry.js";
export type { BlockKind, Kind, PracticeKind } from "./kinds/types.js";
export { loadRig, type ManifestParseResult, parseManifest } from "./load-rig.js";
export { FrontMatterEditError, setFrontMatterFields } from "./markdown/front-matter-edit.js";
export type {
  Beat,
  Block,
  Cheatsheet,
  CheatsheetRow,
  Hunch,
  LayerBody,
  OutlineEntry,
} from "./markdown/layer.js";
export { analogiesOf, buildLayerBody } from "./markdown/layer.js";
export type { MappingRow, OverlayBody, OverlaySection } from "./markdown/overlay.js";
export { buildOverlayBody, mapRowAttributesSchema } from "./markdown/overlay.js";
export { type LinkRef, parseMarkdown, splitFrontMatter, textOf } from "./markdown/parse.js";
export type * from "./model.js";
export * from "./ops/args.js";
export * from "./plan/edits.js";
export { encodedAddress, planEditFlag } from "./plan/flags.js";
export { type OpenWebRun, openWebRun } from "./plan/open-web-run.js";
export {
  type CitingLesson,
  lessonsCiting,
  type RecordsInUse,
  recordsInUse,
} from "./plan/records-in-use.js";
export * from "./plan/sites.js";
export * from "./plan/update-sites.js";
export * from "./progress/level.js";
export * from "./progress/rules.js";
export * from "./reader.js";
export * from "./report.js";
export * from "./schemas/calibration.js";
export * from "./schemas/change-set.js";
export * from "./schemas/curriculum.js";
export * from "./schemas/front-matter.js";
export * from "./schemas/grade.js";
export * from "./schemas/job-log.js";
export * from "./schemas/lock.js";
export * from "./schemas/manifest.js";
export * from "./schemas/practice.js";
export * from "./schemas/proposal.js";
export * from "./schemas/research.js";
export * from "./schemas/sources.js";
export { freeId, MAX_SLUG_LENGTH, toContentId, withSuffix } from "./slug.js";
export * from "./status/time-left.js";
export * from "./status/work.js";
export { GATES, validateRig } from "./validate.js";
export * from "./version.js";
export * from "./web-address.js";
export { parseYaml } from "./yaml.js";
export { appendValues, editYaml, rootOf } from "./yaml-edit.js";
