export interface SnippetProps {
  text: string;
  highlights: readonly (readonly [number, number])[];
}

/** Render highlight ranges as UTF-16 offsets, matching String.slice and the search contract. */
export function Snippet({ text, highlights }: SnippetProps) {
  const clamp = (index: number) => Math.min(text.length, Math.max(0, Math.trunc(index)));
  const ranges = highlights
    .map(([start, end]) => [clamp(start), clamp(end)] as const)
    .filter(([start, end]) => start < end)
    .sort(([a], [b]) => a - b);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(end, last[1]);
    else merged.push([start, end]);
  }
  let cursor = 0;
  return (
    <span className="break-words">
      {merged.map(([start, end]) => {
        const plain = text.slice(cursor, start);
        cursor = end;
        return (
          <span key={start}>
            {plain}
            <mark className="rounded-sm bg-accent-subtle font-semibold text-fg">
              {text.slice(start, end)}
            </mark>
          </span>
        );
      })}
      {text.slice(cursor)}
    </span>
  );
}
