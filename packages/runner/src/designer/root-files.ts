import { type Curriculum, curriculumOutline, type Manifest } from "@learn-rig/contract";

/**
 * Root files of a rig that is its own repository (FEAT-005): `README.md`, `LICENSE` and
 * `.gitignore`. Written only by `new`, only when the rig folder is the repository root, and
 * never over an existing file. Pure templates.
 */

export const ROOT_FILE_NAMES = ["README.md", "LICENSE", ".gitignore"] as const;

/** Canonical pages of common Creative Commons licenses, by SPDX id. */
const LICENSE_URLS: Readonly<Record<string, string>> = {
  "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC-BY-SA-4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  "CC-BY-NC-4.0": "https://creativecommons.org/licenses/by-nc/4.0/",
  "CC-BY-NC-SA-4.0": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  "CC-BY-ND-4.0": "https://creativecommons.org/licenses/by-nd/4.0/",
  "CC-BY-NC-ND-4.0": "https://creativecommons.org/licenses/by-nc-nd/4.0/",
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
};

/** The canonical URL of a license id, when it is a common Creative Commons one. */
export function licenseUrl(license: string): string | undefined {
  return Object.hasOwn(LICENSE_URLS, license) ? LICENSE_URLS[license] : undefined;
}

/** `LICENSE`: a short notice naming the license, with its canonical URL when known. */
export function licenseText(license: string): string {
  const url = licenseUrl(license);
  return [
    `The content of this rig is licensed under ${license}.`,
    ...(url === undefined ? [] : ["", `The license text: ${url}`]),
    "",
  ].join("\n");
}

/** `.gitignore`: operating-system junk only. */
export const GITIGNORE_TEXT = [".DS_Store", "Thumbs.db", "desktop.ini", ""].join("\n");

/** `README.md`: what the rig is, its proposed outline, and how to go on. */
export function readmeText(manifest: Manifest, curriculum: Curriculum): string {
  const lines = [`# ${manifest.title}`, ""];
  if (manifest.description !== undefined) {
    lines.push(manifest.description, "");
  }
  lines.push(
    "## Who it is for",
    "",
    manifest.learner.persona,
    "",
    "## Outline",
    "",
    "```text",
    curriculumOutline(curriculum).trimEnd(),
    "```",
    "",
    "## Next steps",
    "",
    'This topic list is a proposal. Ask for changes with `rig revise <rig> "<note>"`, then',
    "approve it with `rig approve <rig>`. After that, `rig author <rig> --level L0` writes the",
    "first layer of every topic.",
    "",
    "## License",
    "",
    `The content is licensed under ${manifest.license}; see LICENSE.`,
    "",
  );
  return lines.join("\n");
}
