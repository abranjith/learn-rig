export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const round = (value: number) => Math.round(value * 2) / 2;
export function connectorPath(a: Rect, b: Rect, kind: "sequence" | "prerequisite") {
  if (kind === "sequence" && Math.abs(a.y - b.y) < 1)
    return `M ${round(a.x + a.width)} ${round(a.y + a.height / 2)} H ${round(b.x)}`;
  const x = round(a.x + a.width / 2),
    y = round(a.y + a.height),
    end = round(b.x + b.width / 2),
    top = round(b.y),
    mid = round((y + top) / 2);
  return kind === "sequence"
    ? `M ${x} ${y} V ${mid} H ${end} V ${top}`
    : `M ${x} ${y} C ${x} ${mid} ${end} ${mid} ${end} ${top}`;
}
