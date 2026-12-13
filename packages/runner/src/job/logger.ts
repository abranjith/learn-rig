import { type DestinationStream, type Logger, pino } from "pino";

export type { Logger } from "pino";

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Keys whose values are never logged, wherever they appear (plan §10). */
const REDACT = [
  "prompt",
  "instructions",
  "*.prompt",
  "*.instructions",
  "*.env",
  "*.headers",
  "*.*.env",
  "*.*.headers",
];

/** True for a known level name. */
export function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

/**
 * The runner's structured logger (pino). The CLI writes it to stderr at `RIG_LOG_LEVEL`
 * (default `warn`); each job binds its id on a child logger. Prompts, skill text and MCP
 * secrets are redacted even if passed by mistake.
 */
export function createLogger(
  options: { readonly level?: string; readonly destination?: DestinationStream } = {},
): Logger {
  const level = options.level !== undefined && isLogLevel(options.level) ? options.level : "warn";
  return pino(
    { level, base: null, redact: { paths: REDACT, censor: "<redacted>" } },
    options.destination,
  );
}

/** A logger that drops everything (tests, library use). */
export function silentLogger(): Logger {
  return pino({ level: "silent" });
}
