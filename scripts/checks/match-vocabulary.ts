export function findBannedTerms(
  text: string,
  banned: readonly { term: string; pattern?: string | undefined }[],
) {
  return banned
    .flatMap(({ term, pattern }) => {
      const source = pattern ?? term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`\\b(?:${source})\\b`, source === "L[0-9]" ? "g" : "gi");
      return Array.from(text.matchAll(regex), (m) => ({ term, match: m[0], index: m.index }));
    })
    .sort((a, b) => a.index - b.index);
}
