export function depthLabel(levels: readonly { label: string }[], index: number) {
  return levels[index]?.label || `Depth ${index + 1}`;
}
