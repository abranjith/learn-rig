/** Version of the Rig Contract implemented by this package. */
export const CONTRACT_VERSION = "1.2.0";

/**
 * The first contract version of each optional manifest field added after 1.0.0. A rig that
 * uses such a field must declare a contract range that excludes older versions.
 */
export const FIELD_SINCE: Readonly<Record<string, string>> = { startPages: "1.1.0" };

/** File name of a rig's manifest; a folder containing it is a rig. */
export const RIG_MANIFEST_FILE = "rig.yaml";

/** File name of a rig's curriculum. */
export const CURRICULUM_FILE = "curriculum.yaml";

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
