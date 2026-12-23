export const voiceOps = [
  "new",
  "revise",
  "author",
  "quiz",
  "assess",
  "refresh",
  "grade",
  "research",
] as const;
export const voicePath = "skills/learn-rig-voice/references/content-voice.md";
const start = "<!-- learn-rig-voice:start -->",
  end = "<!-- learn-rig-voice:end -->";

export function renderVoiceBlock(source: string) {
  const text = source
    .replaceAll("\r\n", "\n")
    .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, "")
    .trim();
  return [start, text, end].join("\n");
}
/** Preserve every character between the markers except CRLF line endings. */
export function extractVoiceBlock(skill: string) {
  const lines = skill.replaceAll("\r\n", "\n").split("\n");
  const first = lines.indexOf(start),
    last = lines.indexOf(end);
  if (first === -1 && last === -1) return "missing";
  if (
    first < 0 ||
    last <= first ||
    lines.lastIndexOf(start) !== first ||
    lines.lastIndexOf(end) !== last
  )
    return "malformed";
  return lines.slice(first, last + 1).join("\n");
}
