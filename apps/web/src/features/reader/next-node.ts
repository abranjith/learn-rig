import { type AvailableRig, writtenLevels } from "../rig-home/topic-list.js";

export function nextNode(rig: AvailableRig, current: string) {
  const sequence = rig.curriculum.tracks.flatMap((track) =>
    track.nodes.map((node) => ({ node, track })),
  );
  const currentIndex = sequence.findIndex(({ node }) => node.id === current);
  if (currentIndex < 0) return;
  for (const { node, track } of sequence.slice(currentIndex + 1)) {
    if (track.retired || node.retired || node.role === "boss") continue;
    const covered = rig.coverage.tracks
      .find(({ id }) => id === track.id)
      ?.nodes.find(({ id }) => id === node.id);
    const first = writtenLevels(rig.coverage, covered)[0];
    if (first) return { id: node.id, title: node.title, level: first.id };
  }
}
