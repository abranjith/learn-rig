/** Fail at fixture setup if a required example is missing. */
export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing course fixture");
  return value;
}
