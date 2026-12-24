/** Version of the Rig Contract implemented by this package. */
export const CONTRACT_VERSION = "1.4.0";

/**
 * The first contract version of each optional field or file added after 1.0.0. A rig that uses
 * one must declare a contract range that excludes older versions.
 */
export const FIELD_SINCE = {
  startPages: "1.1.0",
  planned: "1.3.0",
  requests: "1.3.0",
  research: "1.3.0",
  update: "1.4.0",
} as const satisfies Readonly<Record<string, string>>;

/** Additions of 1.3 that live outside the manifest. */
export type ResearchField = Exclude<keyof typeof FIELD_SINCE, "startPages" | "update">;

/** File name of a rig's manifest; a folder containing it is a rig. */
export const RIG_MANIFEST_FILE = "rig.yaml";

/** File name of a rig's curriculum. */
export const CURRICULUM_FILE = "curriculum.yaml";

/** File name of a rig's optional research notes (Rig Contract 1.3). */
export const RESEARCH_FILE = "research.yaml";

/** Folder holding one subfolder per node. */
export const NODES_DIR = "nodes";

/** Folder holding kind proposals. */
export const PROPOSALS_DIR = "proposals";

export function layerPath(nodeId: string, level: number): string {
  return `${NODES_DIR}/${nodeId}/L${level}.md`;
}

export function overlayPath(nodeId: string, bridgeId: string): string {
  return `${NODES_DIR}/${nodeId}/bridges/${bridgeId}.md`;
}

export function practicePath(nodeId: string): string {
  return `${NODES_DIR}/${nodeId}/practice.yaml`;
}

export function sourcesPath(nodeId: string): string {
  return `${NODES_DIR}/${nodeId}/sources.yaml`;
}
