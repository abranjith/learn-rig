// Node-only helpers of the Rig Contract (file system access, OS path rules, the source registry).
export { createFsReader, findRigRoot } from "./fs-reader.js";
export { isReusableRigFolder, newRigWorkDir } from "./new-rig-files.js";
export {
  isAbsoluteFor,
  isSameOrInside,
  isUncPath,
  normalizeAbsolute,
  type PathPlatform,
  toPathPlatform,
} from "./paths.js";
export {
  type McpServerDefinition,
  mcpServerDefinitionSchema,
  REDACTED,
  redactMcpServer,
  redactRegistry,
  redactRegistryEntry,
  type SourceRegistry,
  type SourceRegistryEntry,
  type SourceRegistryEntryInput,
  sourceRegistryEntrySchema,
  sourceRegistryEntrySchemaFor,
  sourceRegistrySchema,
  sourceRegistrySchemaFor,
} from "./source-registry.js";
