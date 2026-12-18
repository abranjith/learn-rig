/** The Arena list, optionally focused on one boss node's section. */
export function arenaPath(rig: string, boss?: string) {
  const base = `/rigs/${encodeURIComponent(rig)}/arena`;
  return boss === undefined ? base : `${base}?boss=${encodeURIComponent(boss)}`;
}

/** A scenario's page, optionally showing one attempt. */
export function scenarioPath(rig: string, scenario: string, attempt?: number) {
  const base = `/rigs/${encodeURIComponent(rig)}/arena/${encodeURIComponent(scenario)}`;
  return attempt === undefined ? base : `${base}?attempt=${attempt}`;
}

/** "review" → "Reviews", "boss" → "Bosses"; no noun → "Bosses". */
export function bossHeading(noun: string | undefined) {
  if (noun === undefined || noun.trim() === "") return "Bosses";
  const word = noun.trim();
  const title = word.charAt(0).toUpperCase() + word.slice(1);
  return /(s|x|z|ch|sh)$/i.test(title) ? `${title}es` : `${title}s`;
}
