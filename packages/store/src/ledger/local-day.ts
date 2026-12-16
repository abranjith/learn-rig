/** The learning day rolls over at the configured local wall-clock hour, even on DST days. */
export function localDay(at: Date, dayStartsAtHour: number, timeZone?: string): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "iso8601",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const fields = new Map(formatter.formatToParts(at).map(({ type, value }) => [type, value]));
  const date = `${fields.get("year")?.padStart(4, "0")}-${fields.get("month")}-${fields.get("day")}`;
  if (Number(fields.get("hour")) >= dayStartsAtHour) return date;
  const previous = new Date(`${date}T00:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
}
